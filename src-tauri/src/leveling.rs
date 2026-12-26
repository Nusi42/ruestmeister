//! What the Farm page reads from the game (docs/farm-spec.md, P1): the
//! events running now with their milestones and point rules, and the
//! leveling tables and stock — XP per level, rank-up materials and silver, a
//! stage's champion XP and energy, chickens, brews, the XP Boost and the
//! forge pass's, and the fusion recipes. Every read is a READ; every game
//! name comes from SSOT `leveling`.

use std::collections::{BTreeMap, HashMap};

use gamelink::surface::{surface, SpendSignal};
use gamelink::{GameLink, LinkError};
use serde::Serialize;
use serde_json::Value;
use tauri::State;

use crate::roster::int as i;
use crate::stage_drops::{event_drops, StageDrops};
use autopilot::dump::member;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reward {
    /// "item" (a black-market item id), "resource" (a resource id) or "hero"
    /// (a champion's type id).
    pub kind: String,
    pub id: i64,
    pub count: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Milestone {
    /// 1..n — what a stop rule names.
    pub id: i64,
    pub points: i64,
    pub rewards: Vec<Reward>,
}

/// One condition object of a rule: field → value (an enum by its game name,
/// a number, a bool, or a list of those). A field not named means "any".
pub type RuleCondition = BTreeMap<String, Value>;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PointRule {
    /// The game's action name.
    pub action: String,
    pub points: i64,
    /// Each condition object the rule sets, by the game's member name (its
    /// subject: `Hero`, `Dungeon`, `Artifact`, …). Every one must hold for
    /// the rule to pay.
    pub conditions: BTreeMap<String, RuleCondition>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GameEvent {
    pub id: i64,
    /// The game's own title, in the account's language.
    pub title: String,
    pub state: String,
    /// Unix ms; None when the server's JSON did not name it.
    pub starts_at: Option<i64>,
    /// Unix ms; None when the server's JSON did not name it.
    pub ends_at: Option<i64>,
    pub points: i64,
    pub milestones: Vec<Milestone>,
    pub rules: Vec<PointRule>,
    /// Some farm could score in it: a rule pays for level-ups, rank-ups or a
    /// battle at a place a farm can stand.
    pub farmable: bool,
}

/// Per event id, its (start, end) in Unix ms; either None when not named.
fn dates_by_id(data_json: &str) -> HashMap<i64, (Option<i64>, Option<i64>)> {
    let dj = &surface().leveling.events.data_json;
    let Ok(v) = serde_json::from_str::<Value>(data_json) else { return HashMap::new() };
    v.get(&dj.events)
        .and_then(Value::as_array)
        .map(|evs| {
            evs.iter()
                .filter_map(|e| {
                    let d = e.get(&dj.dates);
                    let at = |k: &str| d.and_then(|d| d.get(k)).and_then(Value::as_i64);
                    Some((e.get(&dj.id)?.as_i64()?, (at(&dj.start), at(&dj.end))))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// One `/events` row as typed values: (id, prototype id, rules, milestones).
fn plugin_rows(raw: &Value) -> HashMap<i64, (i64, Vec<PointRule>, Vec<Milestone>)> {
    let rows = raw.get("events").and_then(Value::as_array).cloned().unwrap_or_default();
    rows.iter()
        .map(|r| {
            let rules = r
                .get("rules")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .map(|x| PointRule {
                            action: x.get("action").and_then(Value::as_str).unwrap_or("").into(),
                            points: i(x, "points"),
                            conditions: conditions_of(x),
                        })
                        .collect()
                })
                .unwrap_or_default();
            let milestones = r
                .get("milestones")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .map(|m| Milestone {
                            id: i(m, "id"),
                            points: i(m, "points"),
                            rewards: m
                                .get("rewards")
                                .and_then(Value::as_array)
                                .map(|rs| {
                                    rs.iter()
                                        .map(|w| Reward {
                                            kind: w
                                                .get("kind")
                                                .and_then(Value::as_str)
                                                .unwrap_or("")
                                                .into(),
                                            id: i(w, "id"),
                                            count: w
                                                .get("count")
                                                .and_then(Value::as_f64)
                                                .unwrap_or(0.0),
                                        })
                                        .collect()
                                })
                                .unwrap_or_default(),
                        })
                        .collect()
                })
                .unwrap_or_default();
            (i(r, "id"), (i(r, "prototypeId"), rules, milestones))
        })
        .collect()
}

/// A rule's `conditions` object as typed maps; anything else is dropped.
fn conditions_of(rule: &Value) -> BTreeMap<String, RuleCondition> {
    rule.get("conditions")
        .and_then(Value::as_object)
        .map(|o| {
            o.iter()
                .filter_map(|(k, v)| {
                    Some((k.clone(), v.as_object()?.clone().into_iter().collect()))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Some farm could score here: a rule pays for level-ups, rank-ups, or a
/// battle at a place a farm can stand (a dungeon win, a drop there, the turns
/// of a turn-attack fight, a campaign battle). Which farm scores is the
/// page's question (`src/farm/points.ts`), asked per place and plan.
fn farmable(rules: &[PointRule]) -> bool {
    let e = &surface().leveling.events;
    let actions = [
        &e.level_up_action,
        &e.rank_up_action,
        &e.gear_upgrade_action,
        &e.gear_collect_action,
        &e.dungeon_battle_action,
        &e.dungeon_reward_action,
        &e.dungeon_turn_action,
        &e.story_battle_action,
    ];
    rules.iter().any(|r| {
        actions.contains(&&r.action)
            && (r.points > 0 || r.conditions.contains_key(&e.turn_rule_field))
    })
}

/// The events running now, each with the milestones of the account's band
/// and the player's points. `all`: also the announced and the finished ones
/// the client still knows (an announced one has no rules or milestones yet).
#[tauri::command]
pub async fn events_now(
    link: State<'_, GameLink>,
    all: Option<bool>,
) -> Result<Vec<GameEvent>, String> {
    read_events(&link, all == Some(true)).await
}

async fn read_events(link: &GameLink, all: bool) -> Result<Vec<GameEvent>, String> {
    let e = &surface().leveling.events;
    let level = link.account().await.map_err(appconfig::link_rejection)?.level;
    let list = link.inspect_items(&e.list_path).await.map_err(appconfig::link_rejection)?;
    let raw = link.events_raw(level).await.map_err(appconfig::link_rejection)?;
    let states = link
        .inspect_items(&surface().paths.quest_states)
        .await
        .map_err(appconfig::link_rejection)?;
    let points: HashMap<i64, i64> = states
        .iter()
        .filter_map(|s| {
            Some((
                s.get(&e.state_prototype_field)?.as_i64()?,
                s.get(&e.state_points_field).and_then(Value::as_i64).unwrap_or(0),
            ))
        })
        .collect();
    let dates = dates_by_id(raw.get("dataJson").and_then(Value::as_str).unwrap_or(""));
    let mut rows = plugin_rows(&raw);

    let mut out = Vec::new();
    for (index, item) in list.iter().enumerate() {
        let state = item.get(&e.state_field).and_then(Value::as_str).unwrap_or("");
        let Some(id) = item.get(&e.id_field).and_then(Value::as_i64) else { continue };
        if state != e.running_state && !all {
            continue;
        }
        // An event without milestones (a path or quest event) is still
        // listed: its points count, and a user may set a target of their own.
        // One not running yet may have no row at all: listed with nothing.
        let (prototype, rules, milestones) = match rows.remove(&id) {
            Some(row) => row,
            None if state != e.running_state => (-1, Vec::new(), Vec::new()),
            None => continue,
        };
        let settings = format!("p:{}.#{index}.{}", e.list_path, e.interface_settings_field);
        let title = link
            .call_static_args(&e.title_helper_type, &e.title_method, &[settings.as_str(), "s:"])
            .await
            .ok()
            .and_then(|v| gamelink::call_returned(&v))
            .unwrap_or_default();
        // Nothing to call it by: the game shows no such event to the player.
        if title.is_empty() {
            continue;
        }
        out.push(GameEvent {
            id,
            title,
            state: state.to_owned(),
            starts_at: dates.get(&id).and_then(|d| d.0),
            ends_at: dates.get(&id).and_then(|d| d.1),
            points: points.get(&prototype).copied().unwrap_or(0),
            farmable: farmable(&rules),
            milestones,
            rules,
        });
    }
    Ok(out)
}

/// One stage's champion XP and energy.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StageXp {
    pub stage_id: i64,
    /// XP of one win for the whole team.
    pub hero_xp: i64,
    /// Places the XP is split over.
    pub team_size: i64,
    pub energy: i64,
    /// What one win gives, for a stage whose drops change with its event;
    /// None for every other stage, and while the event is not on.
    pub drops: Option<StageDrops>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct XpBoost {
    /// Percent added: 100 = twice the XP.
    pub power: f64,
    /// Unix ms.
    pub ends_at: i64,
}

/// One champion a fusion eats.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FusionMaterial {
    pub type_id: i64,
    pub grade: i64,
    pub level: i64,
}

/// One fusion recipe (SSOT `leveling.fusion`).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FusionRecipe {
    /// The champion it makes, by hero type id.
    pub output_type_id: i64,
    pub output_grade: i64,
    /// 1 = one fusion only; None = repeatable.
    pub usage_limit: Option<i64>,
    pub materials: Vec<FusionMaterial>,
}

/// What one brew gives (SSOT `leveling.brewUp`): to any champion, and to
/// one of the brew's own affinity, and the silver using it takes. Every
/// brew of the game gives the same.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrewXp {
    pub xp: i64,
    pub own_affinity: i64,
    pub silver: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LevelingNow {
    /// Rank → XP from level L to L+1 at index L−1.
    pub xp_per_level: BTreeMap<i64, Vec<i64>>,
    /// Rank REACHED → materials it eats.
    pub rank_materials: BTreeMap<i64, i64>,
    /// Rank REACHED → silver.
    pub rank_silver: BTreeMap<i64, i64>,
    /// Rank → the XP a champion of that rank gives as food, at level − 1.
    pub food_xp: BTreeMap<i64, Vec<i64>>,
    /// Rank → the silver feeding one champion of that rank takes.
    pub food_silver: BTreeMap<i64, i64>,
    pub stages: Vec<StageXp>,
    /// Chicken items held, by the rank each stands in for.
    pub chickens: BTreeMap<i64, i64>,
    /// Brews held, by affinity.
    pub brews: BTreeMap<String, i64>,
    /// What one brew gives; None when the game data does not read.
    pub brew_xp: Option<BrewXp>,
    pub xp_barrels: i64,
    /// The silver using one XP Barrel takes; None when it does not read.
    pub barrel_silver: Option<i64>,
    /// The account's silver now: what brews and barrels may spend. None
    /// when it does not read.
    pub silver: Option<i64>,
    /// None: no XP Boost on.
    pub xp_boost: Option<XpBoost>,
    /// The forge pass's XP boost, every active step summed; None: none on.
    /// Its power adds to `xp_boost`'s (measured, `leveling.md` §5).
    pub pass_xp_boost: Option<XpBoost>,
    pub fusions: Vec<FusionRecipe>,
    /// The roster ids placed in a faction guardian slot not yet finished.
    pub guardians: Vec<i64>,
}

/// The XP table's entries (key rank × `key_rank` + level) as rank → list.
fn xp_rows(entries: &[(i64, i64)], key_rank: i64) -> BTreeMap<i64, Vec<i64>> {
    let mut sorted: Vec<_> = entries.to_vec();
    sorted.sort_unstable();
    let mut out: BTreeMap<i64, Vec<i64>> = BTreeMap::new();
    for (key, xp) in sorted {
        let (rank, level) = (key / key_rank, key % key_rank);
        let row = out.entry(rank).or_default();
        if level as usize == row.len() + 1 {
            row.push(xp);
        }
    }
    out
}

/// A grade-keyed table ("Stars2" → n) as rank → n.
fn by_rank(entries: &[(String, i64)], prefix: &str) -> BTreeMap<i64, i64> {
    entries.iter().filter_map(|(k, v)| Some((k.strip_prefix(prefix)?.parse().ok()?, *v))).collect()
}

pub(crate) fn entries_of(raw: &Value) -> Vec<(Value, i64)> {
    raw.get("entries")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|e| Some((e.get("key")?.clone(), e.get("value")?.as_i64()?)))
                .collect()
        })
        .unwrap_or_default()
}

/// A held black-market item's count; 0 for one the account holds none of.
pub(crate) async fn item_count(link: &GameLink, item: &str) -> Result<i64, String> {
    Ok(link.held_item(item).await.map_err(appconfig::link_rejection)?.unwrap_or(0))
}

async fn stage_xp(link: &GameLink, id: i64) -> Option<StageXp> {
    let (l, p) = (&surface().leveling, &surface().price);
    let stage = format!("{}.{id}", p.stage_path);
    let rec = link.appmodel_inspect(&stage).await.ok()?;
    let price = link.appmodel_inspect(&format!("{stage}.{}", p.start_price)).await.ok()?;
    Some(StageXp {
        stage_id: id,
        hero_xp: member(&rec, &l.stage_xp_field)?.as_i64()?,
        team_size: member(&rec, &l.stage_team_size_field)?.as_i64()?,
        energy: member(&price, &l.energy_member).and_then(Value::as_f64).unwrap_or(0.0) as i64,
        drops: event_drops(link, id).await,
    })
}

/// One champion's mastery scrolls by kind, held and spent together: learning
/// or resetting masteries does not move them, only winning scrolls does.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroScrolls {
    id: i64,
    got: BTreeMap<String, i64>,
    /// Every scroll there is: no Minotaur win gives them more.
    full: bool,
}

/// READ — the mastery scrolls of these champions (SSOT
/// `leveling.masteryScrolls`). One whose scrolls do not read is not listed.
#[tauri::command]
pub async fn mastery_scrolls(
    link: State<'_, GameLink>,
    hero_ids: Vec<i64>,
) -> Result<Vec<HeroScrolls>, String> {
    let s = surface();
    let m = &s.leveling.mastery_scrolls;
    let mut out = Vec::new();
    'heroes: for id in hero_ids {
        let record = format!("{}.{id}.{}", s.paths.hero_by_id, s.paths.hero_mastery_field);
        let mut read = Vec::new();
        for dict in [&m.held, &m.spent] {
            match link.inspect_entries_quiet(&format!("{record}.{dict}")).await {
                Ok(entries) => read.extend(entries),
                // A champion who never had a scroll has no record: none.
                Err(LinkError::Rejected { .. }) => {}
                // Not "none": counted from 0, all they hold would look won.
                Err(_) => continue 'heroes,
            }
        }
        let got = scroll_counts(&read, &m.all);
        let full = m.all.iter().all(|(kind, need)| got[kind] >= *need);
        out.push(HeroScrolls { id, got, full });
    }
    Ok(out)
}

/// Held and spent scrolls added up, for every kind there is.
fn scroll_counts(read: &[(String, Value)], all: &BTreeMap<String, i64>) -> BTreeMap<String, i64> {
    all.keys()
        .map(|kind| {
            let n = read.iter().filter(|(k, _)| k == kind).filter_map(|(_, v)| v.as_i64()).sum();
            (kind.clone(), n)
        })
        .collect()
}

/// READ — how many the account holds of each of these black-market items.
#[tauri::command]
pub async fn held_items(
    link: State<'_, GameLink>,
    items: Vec<String>,
) -> Result<BTreeMap<String, i64>, String> {
    let mut out = BTreeMap::new();
    for item in items {
        let count = link.held_item(&item).await.map_err(appconfig::link_rejection)?.unwrap_or(0);
        out.insert(item, count);
    }
    Ok(out)
}

/// READ — the leveling tables and stock, plus the champion XP and energy of
/// each of `stage_ids` (a stage that does not read is left out).
#[tauri::command]
pub async fn leveling_now(
    link: State<'_, GameLink>,
    stage_ids: Vec<i64>,
) -> Result<LevelingNow, String> {
    read_leveling(&link, stage_ids).await
}

async fn read_leveling(link: &GameLink, stage_ids: Vec<i64>) -> Result<LevelingNow, String> {
    let l = &surface().leveling;
    let rej = appconfig::link_rejection;
    let xp_per_level = xp_table(link).await?;
    let (rank_materials, rank_silver) = rank_tables(link).await?;
    let (food_xp, food_silver) = food_tables(link).await?;

    let mut chickens = BTreeMap::new();
    for (rank, item) in &l.chicken_items {
        if let Ok(rank) = rank.parse::<i64>() {
            chickens.insert(rank, item_count(link, item).await?);
        }
    }
    let mut brews = BTreeMap::new();
    for (affinity, item) in &l.brew_items {
        brews.insert(affinity.clone(), item_count(link, item).await?);
    }
    let brew_xp = read_brew_xp(link).await;
    let xp_barrels = item_count(link, &l.xp_barrel_item).await?;
    let barrel_silver = item_silver(link, &l.xp_barrel_item).await;
    let silver = account_silver(link).await;

    let effects = link.inspect_items(&l.effects_path).await.map_err(rej)?;
    let xp_boost = active_effect(link, &effects, &l.xp_boost_effect).await?;
    let pass_xp_boost = active_effect(link, &effects, &l.pass_xp_boost_effect).await?;
    let fusions = read_fusions(link).await?;
    let guardians = read_guardians(link).await;

    let mut stages = Vec::new();
    for id in stage_ids {
        if let Some(s) = stage_xp(link, id).await {
            stages.push(s);
        }
    }
    Ok(LevelingNow {
        xp_per_level,
        rank_materials,
        rank_silver,
        food_xp,
        food_silver,
        stages,
        chickens,
        brews,
        brew_xp,
        xp_barrels,
        barrel_silver,
        silver,
        xp_boost,
        pass_xp_boost,
        fusions,
        guardians,
    })
}

/// What one brew gives, read off the first brew item's data.
async fn read_brew_xp(link: &GameLink) -> Option<BrewXp> {
    let (l, b) = (&surface().leveling, &surface().leveling.brew_up);
    let item = l.brew_items.values().next()?;
    let path = format!("{}.{item}.{}", b.item_data_path, b.level_up_data_field);
    let data = link.appmodel_inspect(&path).await.ok()?;
    Some(BrewXp {
        xp: member(&data, &b.xp_field)?.as_i64()?,
        own_affinity: member(&data, &b.own_xp_field)?.as_i64()?,
        silver: item_silver(link, item).await?,
    })
}

/// The account's silver now.
pub(crate) async fn account_silver(link: &GameLink) -> Option<i64> {
    link.resources().await.ok()?.get(surface().spend_name(SpendSignal::Silver)).map(|v| *v as i64)
}

/// A black-market item's NUMBER, from the game's own enum: what a
/// command's map or array takes.
pub(crate) async fn item_number(link: &GameLink, item: &str) -> Result<i64, String> {
    let enum_type = &surface().shards.item_enum_type;
    link.probe_type(enum_type)
        .await
        .map_err(appconfig::link_rejection)?
        .enum_value(item)
        .ok_or_else(|| format!("{item} not in {enum_type}"))
}

/// How long a leveling write waits for the champion to read changed, and
/// how often it looks.
pub(crate) const READ_BACK: std::time::Duration = std::time::Duration::from_secs(10);
pub(crate) const POLL: std::time::Duration = std::time::Duration::from_millis(300);

/// A write's read-back: asks `probe` every [`POLL`] until it answers
/// `Some`, or [`READ_BACK`] runs out (`None`). A probe's error ends the wait
/// at once.
pub(crate) async fn read_back<T, F, Fut>(mut probe: F) -> Result<Option<T>, String>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<Option<T>, String>>,
{
    let started = std::time::Instant::now();
    loop {
        if let Some(v) = probe().await? {
            return Ok(Some(v));
        }
        if started.elapsed() >= READ_BACK {
            return Ok(None);
        }
        tokio::time::sleep(POLL).await;
    }
}

/// The silver using one leveling item takes (its level-up data's price).
async fn item_silver(link: &GameLink, item: &str) -> Option<i64> {
    let b = &surface().leveling.brew_up;
    let path = format!("{}.{item}.{}.{}", b.item_data_path, b.level_up_data_field, b.price_field);
    let price = link.appmodel_inspect(&path).await.ok()?;
    Some(member(&price, &b.price_silver_field)?.as_f64()? as i64)
}

/// The game's XP table: rank → XP from level L to L+1 at index L−1.
pub(crate) async fn xp_table(link: &GameLink) -> Result<BTreeMap<i64, Vec<i64>>, String> {
    level_table(link, &surface().leveling.xp_table_path).await
}

/// XP from `level` (`xp` of it done) to the top level of rank `grade`, off
/// the game's XP table.
pub(crate) fn xp_to_top(table: &BTreeMap<i64, Vec<i64>>, grade: i64, level: i64, xp: i64) -> i64 {
    let row = table.get(&grade).map(Vec::as_slice).unwrap_or(&[]);
    let steps = surface().static_data.hero_type.max_level_for(grade).saturating_sub(1) as usize;
    let from = (level.max(1) - 1) as usize;
    row.iter().take(steps).skip(from).sum::<i64>() - xp
}

/// What champions give and cost as food: rank → XP per level (level 1 at
/// index 0) and rank → silver each.
pub(crate) async fn food_tables(
    link: &GameLink,
) -> Result<(BTreeMap<i64, Vec<i64>>, BTreeMap<i64, i64>), String> {
    let l = &surface().leveling;
    let xp = level_table(link, &l.feed.xp_table_path).await?;
    let mut silver = BTreeMap::new();
    for rank in xp.keys() {
        let path = format!("{}.{}{rank}", l.feed.price_path, l.grade_prefix);
        let price = link.appmodel_inspect(&path).await.map_err(appconfig::link_rejection)?;
        if let Some(n) = member(&price, &l.brew_up.price_silver_field).and_then(Value::as_f64) {
            silver.insert(*rank, n as i64);
        }
    }
    Ok((xp, silver))
}

/// A table keyed rank × `xp_table_key_rank` + level, as rank → list.
async fn level_table(link: &GameLink, path: &str) -> Result<BTreeMap<i64, Vec<i64>>, String> {
    let l = &surface().leveling;
    let xp = link.appmodel_inspect(path).await.map_err(appconfig::link_rejection)?;
    let xp: Vec<(i64, i64)> =
        entries_of(&xp).into_iter().filter_map(|(k, v)| Some((k.as_i64()?, v))).collect();
    Ok(xp_rows(&xp, l.xp_table_key_rank))
}

/// The game's rank-up tables, keyed by the rank REACHED: the materials it
/// takes and its silver.
pub(crate) async fn rank_tables(
    link: &GameLink,
) -> Result<(BTreeMap<i64, i64>, BTreeMap<i64, i64>), String> {
    let l = &surface().leveling;
    let rej = appconfig::link_rejection;
    let named = |raw: &Value| -> Vec<(String, i64)> {
        entries_of(raw).into_iter().filter_map(|(k, v)| Some((k.as_str()?.to_owned(), v))).collect()
    };
    let mats = named(&link.appmodel_inspect(&l.rank_materials_path).await.map_err(rej)?);
    let silver = named(&link.appmodel_inspect(&l.rank_silver_path).await.map_err(rej)?);
    Ok((by_rank(&mats, &l.grade_prefix), by_rank(&silver, &l.grade_prefix)))
}

/// The active effects of one type summed: their powers added, the earliest
/// end. None when none is on.
async fn active_effect(
    link: &GameLink,
    effects: &[serde_json::Map<String, Value>],
    type_id: &str,
) -> Result<Option<XpBoost>, String> {
    let l = &surface().leveling;
    let mut out: Option<XpBoost> = None;
    for (n, eff) in effects.iter().enumerate() {
        if eff.get(&l.effect_type_field).and_then(Value::as_str) != Some(type_id) {
            continue;
        }
        let finish = link
            .inspect_members(&format!("{}.#{n}.{}", l.effects_path, l.effect_finish_field))
            .await
            .map_err(appconfig::link_rejection)?;
        let Some(ticks) = finish.get(&surface().inbox.ticks_field).and_then(Value::as_i64) else {
            continue;
        };
        let ends_at = autopilot::arena::ticks_to_unix_ms(ticks);
        if ends_at <= crate::store::now_ms() {
            continue;
        }
        let power = eff.get(&l.effect_power_field).and_then(Value::as_f64).unwrap_or(0.0);
        out = Some(match out {
            Some(b) => XpBoost { power: b.power + power, ends_at: b.ends_at.min(ends_at) },
            None => XpBoost { power, ends_at },
        });
    }
    Ok(out)
}

/// A number the walker gave as a number or as its text.
fn int_of(v: Option<&Value>) -> Option<i64> {
    let v = v?;
    v.as_i64().or_else(|| v.as_str()?.parse().ok())
}

/// A rank the walker gave by its enum name (`Stars3`) or as a number.
fn grade_of(v: Option<&Value>) -> Option<i64> {
    let v = v?;
    v.as_i64().or_else(|| v.as_str()?.strip_prefix(&surface().leveling.grade_prefix)?.parse().ok())
}

/// One recipe from its flat item and its materials' items; None when the
/// recipe does not say what it makes.
fn fusion_of(
    item: &serde_json::Map<String, Value>,
    mats: &[serde_json::Map<String, Value>],
) -> Option<FusionRecipe> {
    let f = &surface().leveling.fusion;
    Some(FusionRecipe {
        output_type_id: int_of(item.get(&f.output_field))?,
        output_grade: grade_of(item.get(&f.output_grade_field)).unwrap_or(0),
        usage_limit: int_of(item.get(&f.usage_limit_field)),
        materials: mats
            .iter()
            .filter_map(|m| {
                Some(FusionMaterial {
                    type_id: int_of(m.get(&f.material_type_field))?,
                    grade: grade_of(m.get(&f.material_grade_field)).unwrap_or(0),
                    level: int_of(m.get(&f.material_level_field)).unwrap_or(0),
                })
            })
            .collect(),
    })
}

/// Every fusion recipe the game knows. A recipe list that does not read is
/// empty, never an error: the food rule then keeps nobody back for a fusion.
async fn read_fusions(link: &GameLink) -> Result<Vec<FusionRecipe>, String> {
    let f = &surface().leveling.fusion;
    let Ok(items) = link.appmodel_items(&f.recipes_path).await else { return Ok(Vec::new()) };
    let mut out = Vec::new();
    for (n, item) in items.iter().enumerate() {
        let mats = link
            .appmodel_items(&format!("{}.#{n}.{}", f.recipes_path, f.materials_field))
            .await
            .map_err(appconfig::link_rejection)?;
        out.extend(fusion_of(item, &mats));
    }
    Ok(out)
}

/// The champions placed in a faction guardian slot still open (SSOT
/// `_guardiansComment`): a finished slot names TYPE ids, never roster ones.
/// None while the slots do not read.
async fn read_guardians(link: &GameLink) -> Vec<i64> {
    let g = &surface().leveling.guardians;
    let mut out = Vec::new();
    let Ok(factions) = link.inspect_entries(&g.slots_path).await else { return out };
    for (faction, _) in factions {
        let by_rarity = format!("{}.{faction}.{}", g.slots_path, g.by_rarity_field);
        let Ok(rarities) = link.inspect_entries(&by_rarity).await else { continue };
        for (rarity, _) in rarities {
            let Ok(slots) = link.inspect_items(&format!("{by_rarity}.{rarity}")).await else {
                continue;
            };
            out.extend(slots.iter().flat_map(|s| open_slot_heroes(s, g)));
        }
    }
    out.sort_unstable();
    out.dedup();
    out
}

/// The roster ids in one slot: none once it is finished.
fn open_slot_heroes(
    slot: &serde_json::Map<String, Value>,
    g: &gamelink::surface::GuardiansSurface,
) -> Vec<i64> {
    if slot.get(&g.consumed_field).and_then(Value::as_bool) == Some(true) {
        return Vec::new();
    }
    [&g.first_field, &g.second_field]
        .into_iter()
        .filter_map(|f| slot.get(f).and_then(Value::as_i64).filter(|id| *id > 0))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn held_and_spent_scrolls_count_together() {
        let all = &surface().leveling.mastery_scrolls.all;
        let spent: Vec<(String, Value)> = all.iter().map(|(k, n)| (k.clone(), json!(n))).collect();
        assert_eq!(&scroll_counts(&spent, all), all, "every mastery learned");
        let mut short = spent.clone();
        short[0].1 = json!(40);
        assert_eq!(scroll_counts(&short, all)[&short[0].0], 40);
        short.push((short[0].0.clone(), json!(all[&short[0].0] - 40)));
        assert_eq!(&scroll_counts(&short, all), all, "the rest is held");
        assert!(scroll_counts(&[], all).values().all(|n| *n == 0), "no record");
    }

    #[test]
    fn only_an_open_guardian_slot_names_roster_champions() {
        let g = &surface().leveling.guardians;
        let obj = |v: Value| v.as_object().unwrap().clone();
        let open = obj(json!({ g.first_field.clone(): 11, g.second_field.clone(): 12 }));
        assert_eq!(open_slot_heroes(&open, g), vec![11, 12]);
        let done = obj(json!({ g.first_field.clone(): 450, g.second_field.clone(): 450,
            g.consumed_field.clone(): true }));
        assert!(open_slot_heroes(&done, g).is_empty(), "a finished slot names types");
        assert!(open_slot_heroes(&obj(json!({})), g).is_empty(), "an empty slot");
    }

    #[test]
    fn the_xp_table_becomes_rows_per_rank() {
        let rows = xp_rows(&[(2001, 5), (1002, 2), (1001, 1), (1009, 9)], 1000);
        // A gap (1003..1008 missing) ends the row: no level is invented.
        assert_eq!(rows[&1], vec![1, 2]);
        assert_eq!(rows[&2], vec![5]);
    }

    #[test]
    fn a_fusion_recipe_reads_by_enum_name_or_number() {
        let f = &surface().leveling.fusion;
        let g = |n: i64| json!(format!("{}{n}", surface().leveling.grade_prefix));
        let obj = |v: Value| v.as_object().unwrap().clone();
        let item = obj(json!({ f.output_field.clone(): 51, f.output_grade_field.clone(): g(5),
            f.usage_limit_field.clone(): null }));
        let mats = [
            obj(json!({ f.material_type_field.clone(): 7, f.material_grade_field.clone(): g(4),
                f.material_level_field.clone(): 40 })),
            obj(json!({ f.material_grade_field.clone(): 3 })),
        ];
        let r = fusion_of(&item, &mats).unwrap();
        assert_eq!(r.output_grade, 5);
        assert_eq!(r.usage_limit, None);
        // A material without a type is dropped, never guessed.
        assert_eq!(r.materials, vec![FusionMaterial { type_id: 7, grade: 4, level: 40 }]);
        assert!(fusion_of(&obj(json!({})), &mats).is_none());
        assert_eq!(int_of(Some(&json!("1"))), Some(1));
    }

    #[test]
    fn grade_tables_key_by_rank() {
        let t =
            by_rank(&[("Stars2".into(), 1), ("Stars6".into(), 5), ("Other".into(), 9)], "Stars");
        assert_eq!(t, BTreeMap::from([(2, 1), (6, 5)]));
    }

    #[test]
    fn dates_come_from_the_servers_json() {
        let dj = &surface().leveling.events.data_json;
        let doc = json!({ dj.events.clone(): [
            { dj.id.clone(): 7, dj.dates.clone(): { dj.start.clone(): 1000, dj.end.clone(): 1234 } },
            { dj.id.clone(): 8 }
        ]});
        let dates = dates_by_id(&doc.to_string());
        assert_eq!(dates.get(&7), Some(&(Some(1000), Some(1234))));
        assert_eq!(dates.get(&8), Some(&(None, None)));
        assert!(dates_by_id("not json").is_empty());
    }

    #[test]
    fn an_event_is_farmable_by_a_rule_a_farm_can_score() {
        let e = &surface().leveling.events;
        let rule = |action: &str, points| PointRule {
            action: action.into(),
            points,
            conditions: BTreeMap::new(),
        };
        assert!(farmable(&[rule(&e.level_up_action, 1)]));
        assert!(farmable(&[rule(&e.rank_up_action, 5)]));
        assert!(farmable(&[rule(&e.gear_upgrade_action, 5)]));
        assert!(farmable(&[rule(&e.dungeon_battle_action, 3)]));
        assert!(farmable(&[rule(&e.dungeon_reward_action, 1)]));
        assert!(!farmable(&[rule(&e.rank_up_action, 0), rule("Other", 9)]));
        // A turn-attack rule pays by its formula; its own points read 0.
        assert!(!farmable(&[rule(&e.dungeon_turn_action, 0)]));
        let mut turn = rule(&e.dungeon_turn_action, 0);
        turn.conditions.insert(e.turn_rule_field.clone(), BTreeMap::new());
        assert!(farmable(&[turn]));
    }

    #[test]
    fn plugin_rows_keep_rules_and_milestones() {
        let raw = json!({"events": [{"id": 3, "prototypeId": 30,
            "rules": [{"action": "A", "points": 2,
                "conditions": {"Dungeon": {"Region": "R", "MinNumber": 4}, "Odd": 1}}],
            "milestones": [{"id": 1, "points": 250, "rewards": [{"kind": "item", "id": 9, "count": 2}]}]}]});
        let rows = plugin_rows(&raw);
        let (proto, rules, ms) = &rows[&3];
        assert_eq!(*proto, 30);
        assert_eq!(rules[0].points, 2);
        // A condition object keeps its fields; a value that is no object is dropped.
        assert_eq!(rules[0].conditions.len(), 1);
        assert_eq!(rules[0].conditions["Dungeon"]["MinNumber"], json!(4));
        assert_eq!(ms[0].rewards[0], Reward { kind: "item".into(), id: 9, count: 2.0 });
    }
}
