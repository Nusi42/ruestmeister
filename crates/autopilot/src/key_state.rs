//! What a routine's KEY LEGS read before they spend a key — the Demon Lord's
//! keys and today's damage per tier, the Faction Wars crypt keys and the
//! highest stage won per ladder, the Doom Tower keys and floors. A READ of
//! the session model and static data; nothing here opens a screen except
//! the Grim Forest slots (`forest_map`).
//!
//! Every path comes from the SSOT (`keyLegs`, `_keyLegsComment`). The stage
//! ids to look at are the CALLER's (the stage corpus lives in the app), so
//! nothing here composes an id.

use std::collections::BTreeMap;

use gamelink::surface::surface;
use gamelink::GameLink;
use serde::{Deserialize, Serialize};

use crate::dungeon::{open_screen, set_dropdown, wait_for};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClanBossState {
    pub keys: f64,
    pub max_keys: f64,
    pub key_hours: f64,
    pub refresh_hour_utc: f64,
    /// When today's boss started (ms since the epoch, UTC).
    pub start_ms: i64,
    /// This account's damage today, by tier enum name (absent = none).
    pub damage: BTreeMap<String, f64>,
    /// The keys it spent on each tier today.
    pub spent: BTreeMap<String, f64>,
    /// The hardest tier quick battle is open for; None = none read.
    pub quick_max: Option<String>,
    /// The top chest's share of a tier's health, in percent.
    pub top_percent: f64,
}

/// One Faction Wars ladder to look at: its stage ids in order.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LadderAsk {
    pub region: String,
    pub difficulty: String,
    pub ids: Vec<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LadderBest {
    pub region: String,
    pub difficulty: String,
    /// The highest stage won (1-based); 0 = none.
    pub best: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FactionState {
    /// Crypt keys by resource id (`FractionWarKey_<faction>`); absent = 0.
    pub keys: BTreeMap<String, f64>,
    pub best: Vec<LadderBest>,
    pub hard_open: bool,
    /// The factions (HeroFraction names) whose crypt is open today, read off
    /// the Faction Wars map; None when it was not asked for or not read.
    pub open: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TowerState {
    pub gold: f64,
    pub silver: f64,
    /// The rotation now: the corpus region key (DoomTower1..3).
    pub region: String,
    pub left_seconds: f64,
    /// The difficulties the account can climb.
    pub difficulties: Vec<String>,
    /// Difficulty → the stage id of the highest floor WON this rotation.
    pub reached: BTreeMap<String, i64>,
    /// Of the stage ids asked, the ones won this rotation (secret rooms).
    pub passed: Vec<i64>,
    /// Of the secret rooms asked, the ones OPEN: their opening floor won.
    pub unlocked: Vec<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyState {
    /// None when the account has no clan boss to read (no clan).
    pub clan_boss: Option<ClanBossState>,
    pub faction_wars: FactionState,
    /// None when the tower is not open yet.
    pub doom_tower: Option<TowerState>,
    /// None when the city cannot be read.
    pub cursed_city: Option<crate::cursed_city::CityState>,
    /// None when the forest cannot be read.
    pub grim_forest: Option<crate::grim_forest::ForestState>,
    /// None when the fortress cannot be read.
    pub iron_twins: Option<IronTwinsState>,
}

/// The Iron Twins Fortress (SSOT `keyLegs._ironTwinsComment`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IronTwinsState {
    pub keys: f64,
    pub max_keys: f64,
    /// Region (corpus key) -> the days it is open: DayOfWeek values, Sunday
    /// 0 .. Saturday 6, of a UTC day.
    pub open_days: BTreeMap<String, Vec<i64>>,
    /// Region -> the highest stage won (0 = none).
    pub best: BTreeMap<String, usize>,
}

fn num(v: Option<&serde_json::Value>) -> Option<f64> {
    v.and_then(|v| v.as_f64().or_else(|| v.as_str()?.parse().ok()))
}

/// Whether a missed read is news. A read that should always answer logs its
/// failure; one whose object is routinely absent (a stage never won has no
/// entry) stays quiet, or every key-state read would warn.
#[derive(Clone, Copy)]
enum Expect {
    Present,
    MayBeAbsent,
}

async fn member(
    link: &GameLink,
    path: &str,
    field: &str,
    expect: Expect,
) -> Option<serde_json::Value> {
    let members = match expect {
        Expect::Present => link.inspect_members(path).await,
        Expect::MayBeAbsent => link.inspect_members_quiet(path).await,
    };
    members.ok()?.remove(field)
}

async fn static_member(link: &GameLink, path: &str, field: &str) -> Option<serde_json::Value> {
    let raw = link.appmodel_inspect(path).await.ok()?;
    crate::dump::member(&raw, field).cloned()
}

/// Whether a stage was won this rotation / ever (a stage never won has no key).
async fn passed(link: &GameLink, stage_id: i64) -> bool {
    let fw = &surface().key_legs.faction_wars;
    let path = format!("{}.{stage_id}", fw.stage_results);
    member(link, &path, &fw.passed, Expect::MayBeAbsent)
        .await
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

/// The highest stage won on a ladder whose stages are won in order: a
/// binary search, a handful of reads instead of one per stage.
async fn best_of(link: &GameLink, ids: &[i64]) -> usize {
    let (mut lo, mut hi) = (0usize, ids.len());
    while lo < hi {
        let mid = (lo + hi).div_ceil(2);
        if passed(link, ids[mid - 1]).await {
            lo = mid;
        } else {
            hi = mid - 1;
        }
    }
    lo
}

/// READ — the highest stage won on each ladder asked, for a ladder won in
/// order whose results are lifetime (campaign, dungeons). ONE read of the
/// result dictionary's keys says which stages were fought, and each ladder
/// climbs on from its top one by `Passed`. The climb is needed: the bridge
/// cuts a long dictionary short, so an old account's keys miss stages it
/// won. A region open only during an event is left out while it is closed.
/// None when the dictionary does not read.
pub async fn stages_won(link: &GameLink, ladders: &[LadderAsk]) -> Option<Vec<LadderBest>> {
    let fw = &surface().key_legs.faction_wars;
    let fought: std::collections::HashSet<i64> = link
        .inspect_int_entries(&fw.stage_results)
        .await
        .ok()?
        .into_iter()
        .map(|(k, _)| k)
        .collect();
    let mut out = Vec::with_capacity(ladders.len());
    let windows = &surface().areas.lifetime_results.event_windows;
    for l in ladders {
        if windows.contains_key(&l.region) && event_open(link, &l.region).await.is_none() {
            continue;
        }
        let mut best = l.ids.iter().rposition(|id| fought.contains(id)).unwrap_or(0);
        while best < l.ids.len() && passed(link, l.ids[best]).await {
            best += 1;
        }
        out.push(LadderBest { region: l.region.clone(), difficulty: l.difficulty.clone(), best });
    }
    Some(out)
}

async fn clan_boss(link: &GameLink) -> Option<ClanBossState> {
    let s = &surface().key_legs.clan_boss;
    let (user_obj, user_field) = s.user_id.rsplit_once('.')?;
    let user =
        member(link, user_obj, user_field, Expect::Present).await.and_then(|v| v.as_i64())?;
    let ticks =
        member(link, &s.start_time, &s.ticks, Expect::Present).await.and_then(|v| v.as_i64())?;
    let tiers = link.inspect_items(&s.bosses).await.ok()?;
    let (mut damage, mut spent) = (BTreeMap::new(), BTreeMap::new());
    for (i, tier) in tiers.iter().enumerate() {
        let Some(id) = tier.get(&s.id).and_then(|v| v.as_str()) else { continue };
        let path = format!("{}.#{i}.{}.{user}", s.bosses, s.attacks);
        // A tier this account has not fought has no entry (or no dict at all).
        let Ok(attack) = link.inspect_members_quiet(&path).await else { continue };
        if let Some(d) = num(attack.get(&s.damage)) {
            damage.insert(id.to_owned(), d);
        }
        if let Some(k) = num(attack.get(&s.spent_keys)) {
            spent.insert(id.to_owned(), k);
        }
    }
    let ranges = link.appmodel_inspect(&s.reward_ranges).await.ok();
    let top_percent = ranges
        .as_ref()
        .and_then(|r| r.get("items")?.as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|r| num(r.get(&s.low_percent)))
        .fold(0.0, f64::max);
    let quick_max = member(link, &s.quick_max, &s.quick_max_field, Expect::Present)
        .await
        .and_then(|v| v.as_str().map(str::to_owned))
        // A Nullable's placeholder is not a value.
        .filter(|v| !v.starts_with('<'));
    Some(ClanBossState {
        keys: num(member(link, &surface().paths.resources_root, &s.keys, Expect::Present)
            .await
            .as_ref())
        .unwrap_or(0.0),
        max_keys: num(static_member(link, &s.settings, &s.max_keys).await.as_ref())?,
        key_hours: num(static_member(link, &s.settings, &s.free_key_hours).await.as_ref())?,
        refresh_hour_utc: num(static_member(link, &s.settings, &s.refresh_hour_utc)
            .await
            .as_ref())?,
        start_ms: crate::arena::ticks_to_unix_ms(ticks),
        damage,
        spent,
        quick_max,
        top_percent,
    })
}

async fn faction_wars(link: &GameLink, ladders: &[LadderAsk]) -> FactionState {
    let sf = surface();
    let fw = &sf.key_legs.faction_wars;
    let prefix = &sf.resource_ids.faction_key_prefix;
    let keys = link
        .inspect_entries(&sf.raw_values_path())
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|(k, _)| k.starts_with(prefix.as_str()))
        .filter_map(|(k, v)| Some((k, v.as_f64()?)))
        .collect();
    let mut best = Vec::with_capacity(ladders.len());
    for l in ladders {
        best.push(LadderBest {
            region: l.region.clone(),
            difficulty: l.difficulty.clone(),
            best: best_of(link, &l.ids).await,
        });
    }
    let hard_open = member(link, &fw.wrapper, &fw.max_seen, Expect::Present)
        .await
        .and_then(|v| v.as_str().map(|s| s == fw.hard))
        == Some(true);
    FactionState { keys, best, hard_open, open: None }
}

/// An enum probe's members as (name, value); None when the probe failed.
fn enum_members(probe: gamelink::LinkResult<gamelink::TypeProbe>) -> Option<Vec<(String, i64)>> {
    Some(probe.ok()?.values.into_iter().map(|v| (v.name, v.value)).collect())
}

/// READ — which crypts are open today, off the game's rotation record (SSOT
/// `keyLegs.factionWars._openComment`): the factions' HeroFraction names.
/// None when the record will not read.
pub async fn open_crypts(link: &GameLink) -> Option<Vec<String>> {
    let fw = &surface().key_legs.faction_wars;
    let o = &fw.open;
    let hold = GameLink::hold_name("factionWarsDays");
    let open = async {
        link.call_static_hold(&o.holder, &o.get, &hold).await.ok()?;
        let at = format!("@held:{hold}");
        let dict = link.context_inspect(&at, Some(&o.days)).await.ok()?;
        let names: BTreeMap<i64, String> =
            enum_members(link.probe_type(&fw.map.fraction_enum).await)?
                .into_iter()
                .map(|(name, value)| (value, name))
                .collect();
        let today = appconfig::now_ms().div_euclid(appconfig::DAY_MS);
        let mut open = Vec::new();
        for e in dict.get("dict")?.get("entries")?.as_array()? {
            let (Some(slot), Some(key)) =
                (e.get("slot").and_then(|v| v.as_i64()), e.get("key").and_then(|v| v.as_i64()))
            else {
                continue;
            };
            let days =
                link.context_inspect(&at, Some(&format!("{}/#{slot}", o.days))).await.ok()?;
            let open_today =
                days.get("values")?.as_array()?.iter().filter_map(|v| v.as_i64()).any(|t| {
                    crate::arena::ticks_to_unix_ms(t).div_euclid(appconfig::DAY_MS) == today
                });
            // A faction the enum does not name is skipped, not the whole read.
            if let Some(name) = names.get(&key).filter(|_| open_today) {
                open.push(name.clone());
            }
        }
        open.sort();
        Some(open)
    }
    .await;
    let _ = link.held_drop(&hold).await;
    open
}

/// READ — when the event that has `region` open now started (Unix ms). None
/// while it is closed, when its record does not read, and for a region no
/// event opens (SSOT `areas.lifetimeResults.eventWindows`).
pub async fn event_open(link: &GameLink, region: &str) -> Option<i64> {
    let w = surface().areas.lifetime_results.event_windows.get(region)?;
    let o = &surface().key_legs.faction_wars.open;
    let hold = GameLink::hold_name("eventWindow");
    let dump = async {
        link.call_static_hold(&o.holder, &o.get, &hold).await.ok()?;
        // No event set: the record is null, and the path does not resolve.
        link.context_inspect_quiet(&format!("@held:{hold}"), Some(&w.data)).await.ok()
    }
    .await;
    let _ = link.held_drop(&hold).await;
    running_since(&dump?, w, appconfig::now_ms())
}

/// The start of an event record's window (Unix ms) if `now_ms` is in it.
fn running_since(
    dump: &serde_json::Value,
    w: &gamelink::surface::EventWindow,
    now_ms: i64,
) -> Option<i64> {
    let at = |name: &str| {
        crate::dump::field(dump, name)?.get("i64")?.as_i64().map(crate::arena::ticks_to_unix_ms)
    };
    let from = at(&w.from)?;
    (from..at(&w.to)?).contains(&now_ms).then_some(from)
}

/// WRITE (a screen's state, nothing spent) — puts the Faction Wars map on
/// the difficulty a crypt's door should open on: `difficulty` is the corpus
/// ladder key (SSOT `keyLegs.factionWars.map._difficultyComment`). Answers
/// whether the map now reads it; false for a ladder the map has no value for.
pub async fn set_crypt_difficulty(link: &GameLink, difficulty: &str) -> Result<bool, String> {
    let m = &surface().key_legs.faction_wars.map;
    let Some(&want) = m.difficulty_of.get(difficulty) else { return Ok(false) };
    if !open_screen(link, &m.screen, &m.hud).await.map_err(appconfig::link_rejection)? {
        return Ok(false);
    }
    if !set_dropdown(link, &m.hud, &m.selected, &m.read, &m.set, want)
        .await
        .map_err(appconfig::link_rejection)?
    {
        return Ok(true);
    }
    let now = || async { link.context_read_int(&m.hud, Some(&m.selected), &m.read).await };
    let took = wait_for(|| async { now().await == Some(want) }).await;
    verify!("crypt map switched to {difficulty}: took {took}");
    Ok(took)
}

async fn doom_tower(link: &GameLink, secret: &[i64]) -> Option<TowerState> {
    let s = &surface().key_legs;
    let t = &s.doom_tower;
    let wrapper = link.inspect_members(&t.wrapper).await.ok()?;
    let region = wrapper.get(&t.region)?.as_str()?.to_owned();
    let res = link.inspect_members(&surface().paths.resources_root).await.ok()?;
    let difficulties: Vec<String> = link
        .inspect_values(&t.difficulties)
        .await
        .unwrap_or_default()
        .into_iter()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect();
    // The highest floor WON this rotation, per difficulty, off the stage
    // results (floors are won in order). Not the game's StageIndicator:
    // that follows the floor played LAST, so a boss replayed below sent the
    // climb to a floor already won.
    let mut reached = BTreeMap::new();
    for d in &difficulties {
        let ids = gamelink::place::ladder_stage_ids(&region, d);
        let best = best_of(link, &ids).await;
        if best > 0 {
            reached.insert(d.clone(), ids[best - 1]);
        }
    }
    let left_seconds =
        num(member(link, &format!("{}.{}", t.wrapper, t.left), &t.left_seconds, Expect::Present)
            .await
            .as_ref())
        .unwrap_or(0.0);
    let mut won = Vec::new();
    let mut unlocked = Vec::new();
    for &id in secret {
        if passed(link, id).await {
            won.push(id);
        }
        let room = format!("{}.{id}.{}", surface().price.stage_path, t.secret_chamber);
        let opens = static_member(link, &room, &t.open_stage_id).await.and_then(|v| v.as_i64());
        if let Some(floor) = opens {
            if passed(link, floor).await {
                unlocked.push(id);
            }
        }
    }
    Some(TowerState {
        gold: num(res.get(&t.gold_keys)).unwrap_or(0.0),
        silver: num(res.get(&t.silver_keys)).unwrap_or(0.0),
        region,
        left_seconds,
        difficulties,
        reached,
        passed: won,
        unlocked,
    })
}

async fn iron_twins(link: &GameLink) -> Option<IronTwinsState> {
    let s = surface();
    let it = &s.key_legs.iron_twins;
    let (resources, max_keys, day_enum) = futures_util::future::join3(
        link.resources(),
        static_member(link, &it.settings, &it.max_keys),
        link.probe_type(&it.day_of_week_enum),
    )
    .await;
    let keys = resources.ok()?.get(&it.keys).copied().unwrap_or(0.0);
    let max_keys = num(max_keys.as_ref())?;
    let day_of: BTreeMap<String, i64> = enum_members(day_enum)?.into_iter().collect();
    // The four keeps at once (see `read_key_state`); each one's binary
    // search stays in order, as each step needs the last.
    let keeps = futures_util::future::join_all(it.doors.keys().map(|region| {
        let day_of = &day_of;
        async move {
            let ids = gamelink::place::first_ladder_stage_ids(region);
            let &first = ids.first()?;
            // A List<DayOfWeek>: its own dump carries the names (never index it).
            let path = format!("{}.{first}.{}", s.price.stage_path, it.open_days);
            let days: Vec<i64> = link
                .appmodel_inspect(&path)
                .await
                .ok()
                .and_then(|raw| raw.get("items")?.as_array().cloned())
                .unwrap_or_default()
                .into_iter()
                .filter_map(|v| day_of.get(v.as_str()?).copied())
                .collect();
            Some((region.clone(), days, best_of(link, &ids).await))
        }
    }))
    .await;
    let (mut open_days, mut best) = (BTreeMap::new(), BTreeMap::new());
    for (region, days, top) in keeps.into_iter().flatten() {
        open_days.insert(region.clone(), days);
        best.insert(region, top);
    }
    Some(IronTwinsState { keys, max_keys, open_days, best })
}

/// READ — the state every key leg plans from. `ladders` are the Faction Wars
/// ladders to look at, `secret` the Doom Tower stage ids (secret rooms) whose
/// wins this rotation the caller wants.
/// Which crypts are open today is always read (a model read). `forest_map`
/// opens the Grim Forest map on that difficulty to read its slots.
pub async fn read_key_state(
    link: &GameLink,
    ladders: &[LadderAsk],
    secret: &[i64],
    forest_map: Option<&str>,
) -> KeyState {
    // The model reads at once: the bridge drains every queued request in
    // the same frame (its per-frame budget), so they share their frame waits
    // instead of paying one each. The ones that navigate run after, alone —
    // a read never races a screen change.
    let (mut faction_wars, clan_boss, doom_tower, iron_twins) = futures_util::future::join4(
        faction_wars(link, ladders),
        clan_boss(link),
        doom_tower(link, secret),
        iron_twins(link),
    )
    .await;
    faction_wars.open = open_crypts(link).await;
    KeyState {
        clan_boss,
        faction_wars,
        doom_tower,
        cursed_city: crate::cursed_city::read(link).await,
        grim_forest: crate::grim_forest::read(link, forest_map).await,
        iron_twins,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enum_members_read_name_and_value_in_order() {
        let probe: gamelink::TypeProbe = serde_json::from_value(serde_json::json!({
            "exists": true, "enum": true,
            "values": [{ "name": "Monday", "value": 0 }, { "name": "Tuesday", "value": 1 }],
        }))
        .unwrap();
        assert_eq!(
            enum_members(Ok(probe)),
            Some(vec![("Monday".to_string(), 0), ("Tuesday".to_string(), 1)])
        );
    }

    #[test]
    fn an_event_is_open_from_its_start_to_its_end() {
        let w = &surface().areas.lifetime_results.event_windows["EventDungeon"];
        // .NET ticks of 1000 s and 2000 s after the Unix epoch.
        let ticks = |s: i64| 621_355_968_000_000_000 + s * 10_000_000;
        let dump = serde_json::json!({ "fields": [
            { "name": w.from, "type": "DateTime", "i64": ticks(1000) },
            { "name": w.to, "type": "DateTime", "i64": ticks(2000) },
        ] });
        assert_eq!(running_since(&dump, w, 999_999), None, "not yet");
        assert_eq!(running_since(&dump, w, 1_000_000), Some(1_000_000));
        assert_eq!(running_since(&dump, w, 2_000_000), None, "over");
        assert_eq!(running_since(&serde_json::json!({}), w, 1_500_000), None, "no record");
    }
}
