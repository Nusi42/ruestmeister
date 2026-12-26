//! The account's relics and gems — the Relics page. Reads what the account
//! holds (relics with their gem slots, gems, Basalt, Starstones), levels a
//! relic up, ranks one up, and ticks relics or gems for sale in the game's
//! own relic storage (the player presses Sell there; nothing here sells).
//!
//! The paths are the SSOT's `relics` block; the costs and rules come from the
//! relic corpus (`relics.json` `rules`). Every write is CHECKED HERE first,
//! with the game's own rules, against a fresh read: the game refuses a bad
//! request in its client, spends nothing — and raises a blocking error box
//! while the bridge still answers `dispatched`. So nothing the game would
//! refuse is ever sent, and every write is read back. Evidence:
//! docs/reference/data/relic-upgrade.md.

use appconfig::{app_messages, err_msg, link_rejection, UiMsg};
use autopilot::dump::{field_i32, SIZE};
use gamelink::{
    surface::{surface, RelicTabPaths},
    GameLink,
};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::sync::OnceLock;
use tauri::State;

/// Relics whose gem slots are read per bridge hop. The probes ride a GET
/// query: 12 relics of up to 4 slots stay well inside the listener's URL limit
/// (60 overflowed it and the connection dropped).
const SOCKET_CHUNK: usize = 12;

/// One relic the account holds.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OwnedRelic {
    pub id: i64,
    /// Joins `relics.json` `relics[].id`.
    pub type_id: i64,
    pub rank: i64,
    pub level: i64,
    /// Worn by a champion (the game's `IsActivated`).
    pub equipped: bool,
    pub sockets: Vec<RelicSocket>,
}

/// One gem slot: its shape (a gem fits only its own shape) and the gem in it.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RelicSocket {
    pub shape: String,
    pub stone_id: Option<i64>,
}

/// One gem the account holds.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OwnedStone {
    pub id: i64,
    /// Joins `relics.json` `stones[].id`.
    pub type_id: i64,
    /// In a relic's slot.
    pub equipped: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelicInventory {
    pub relics: Vec<OwnedRelic>,
    pub stones: Vec<OwnedStone>,
    /// Basalt held per rank: `basalt[r - 1]` is rank r's.
    pub basalt: Vec<i64>,
    pub starstones: f64,
}

/// The corpus rules a write is checked against.
struct Rules {
    max_level_by_rank: BTreeMap<i64, i64>,
    /// The Starstones it costs to REACH a level.
    level_prices: BTreeMap<i64, f64>,
    /// The resource id the ladder prices in.
    starstone: String,
    /// The black-market item one rank-up item of that rank costs.
    basalt_by_rank: BTreeMap<i64, String>,
}

fn rank_number(name: &str) -> Option<i64> {
    name.strip_prefix(surface().battle.setup.build.relic_rank_prefix.as_str())?.parse().ok()
}

fn rules() -> &'static Rules {
    static RULES: OnceLock<Rules> = OnceLock::new();
    RULES.get_or_init(|| {
        let corpus: Value =
            serde_json::from_str(crate::damage::RELICS_JSON).expect("relics.json parses");
        let r = &corpus["rules"];
        let by_rank = |v: &Value| -> BTreeMap<i64, Value> {
            v.as_object()
                .map(|m| m.iter().filter_map(|(k, v)| Some((rank_number(k)?, v.clone()))).collect())
                .unwrap_or_default()
        };
        let mut starstone = String::new();
        let level_prices = r["levelPrices"]
            .as_object()
            .map(|m| {
                m.iter()
                    .filter_map(|(level, cost)| {
                        let (id, amount) = cost.as_object()?.iter().next()?;
                        starstone = id.clone();
                        Some((level.parse().ok()?, amount.as_f64()?))
                    })
                    .collect()
            })
            .unwrap_or_default();
        Rules {
            max_level_by_rank: by_rank(&r["maxLevelByRank"])
                .into_iter()
                .filter_map(|(k, v)| Some((k, v.as_i64()?)))
                .collect(),
            level_prices,
            starstone,
            basalt_by_rank: by_rank(&r["rankUpItemByRank"])
                .into_iter()
                .filter_map(|(k, v)| Some((k, v.as_str()?.to_owned())))
                .collect(),
        }
    })
}

impl Rules {
    fn top_level(&self, rank: i64) -> i64 {
        self.max_level_by_rank.get(&rank).copied().unwrap_or(0)
    }
    fn top_rank(&self) -> i64 {
        self.max_level_by_rank.keys().max().copied().unwrap_or(0)
    }
    /// Starstones from `from` up to `to` (each level priced as reached).
    fn level_cost(&self, from: i64, to: i64) -> f64 {
        ((from + 1)..=to).map(|l| self.level_prices.get(&l).copied().unwrap_or(0.0)).sum()
    }
}

fn int(v: Option<&Value>) -> Option<i64> {
    v.and_then(Value::as_i64)
}

// ── reading ────────────────────────────────────────────────────────────────

/// The relics' scalar members, in list order (index = the list position the
/// socket probes address).
async fn relic_rows(link: &GameLink) -> Result<Vec<OwnedRelic>, String> {
    let p = &surface().paths;
    let items = link.inspect_items(&p.relics_list_path).await.map_err(link_rejection)?;
    Ok(items
        .iter()
        .map(|i| OwnedRelic {
            id: int(i.get(&p.relic_instance_id_field)).unwrap_or(0),
            type_id: int(i.get(&p.relic_type_id_field)).unwrap_or(0),
            rank: i
                .get(&p.relic_rank_field)
                .and_then(Value::as_str)
                .and_then(rank_number)
                .unwrap_or(0),
            level: int(i.get(&p.relic_level_field)).unwrap_or(0),
            // A Nullable that holds no value is absent from the item.
            equipped: i.get(&p.relic_activated_field).and_then(Value::as_bool) == Some(true),
            sockets: Vec::new(),
        })
        .collect())
}

/// Fills every relic's gem slots: a slot count per relic, then each slot's
/// shape and gem, a chunk of relics per hop. A probe reads the relic's id
/// beside its slots, so a list that shifted between hops leaves that relic's
/// slots empty rather than pinning another relic's on it.
async fn fill_sockets(link: &GameLink, relics: &mut [OwnedRelic]) -> Result<(), String> {
    let p = &surface().paths;
    let r = &surface().relics;
    let at = |i: usize| format!("{}.#{i}", p.relics_list_path);
    for start in (0..relics.len()).step_by(SOCKET_CHUNK) {
        let end = (start + SOCKET_CHUNK).min(relics.len());
        let sizes: Vec<String> = (start..end)
            .flat_map(|i| {
                [
                    format!("{}.{}", at(i), p.relic_instance_id_field),
                    format!("{}.{}.{SIZE}", at(i), r.sockets_field),
                ]
            })
            .collect();
        let got = link.probe_many(&sizes.join(",")).await.map_err(link_rejection)?;
        let value = |path: &str| got.get(path).filter(|p| p.resolved).and_then(|p| p.value.clone());
        let mut slots = Vec::new();
        for i in start..end {
            let id =
                value(&format!("{}.{}", at(i), p.relic_instance_id_field)).and_then(|v| v.as_i64());
            if id != Some(relics[i].id) {
                continue;
            }
            let n = value(&format!("{}.{}.{SIZE}", at(i), r.sockets_field))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            for s in 0..n {
                slots.push((i, s));
            }
        }
        if slots.is_empty() {
            continue;
        }
        let paths: Vec<String> = slots
            .iter()
            .flat_map(|(i, s)| {
                let base = format!("{}.{}.#{s}", at(*i), r.sockets_field);
                [
                    format!("{base}.{}", r.socket_shape_field),
                    format!("{base}.{}", r.socket_stone_id_field),
                ]
            })
            .collect();
        let got = link.probe_many(&paths.join(",")).await.map_err(link_rejection)?;
        let value = |path: &str| got.get(path).filter(|p| p.resolved).and_then(|p| p.value.clone());
        for (i, s) in slots {
            let base = format!("{}.{}.#{s}", at(i), r.sockets_field);
            relics[i].sockets.push(RelicSocket {
                shape: value(&format!("{base}.{}", r.socket_shape_field))
                    .and_then(|v| v.as_str().map(str::to_owned))
                    .unwrap_or_default(),
                stone_id: value(&format!("{base}.{}", r.socket_stone_id_field))
                    .and_then(|v| v.as_i64()),
            });
        }
    }
    Ok(())
}

async fn stone_rows(link: &GameLink) -> Result<Vec<OwnedStone>, String> {
    let p = &surface().paths;
    let r = &surface().relics;
    let items = link.inspect_items(&r.stones_list_path).await.map_err(link_rejection)?;
    Ok(items
        .iter()
        .map(|i| OwnedStone {
            id: int(i.get(&r.stone_id_field)).unwrap_or(0),
            type_id: int(i.get(&r.stone_type_id_field)).unwrap_or(0),
            equipped: i.get(&p.relic_activated_field).and_then(Value::as_bool) == Some(true),
        })
        .collect())
}

/// Basalt's item names, rank 1 first.
pub(crate) fn basalt_items() -> impl Iterator<Item = &'static String> {
    rules().basalt_by_rank.values()
}

/// Basalt per rank, rank 1 first; 0 for one the account holds none of.
async fn basalt(link: &GameLink) -> Result<Vec<i64>, String> {
    let rules = rules();
    let mut out = Vec::new();
    for rank in 1..rules.top_rank() {
        out.push(match rules.basalt_by_rank.get(&rank) {
            Some(item) => crate::leveling::item_count(link, item).await?,
            None => 0,
        });
    }
    Ok(out)
}

async fn starstones(link: &GameLink) -> Result<f64, String> {
    let held = crate::resource_ids_of(link).await?;
    Ok(held.get(&rules().starstone).copied().unwrap_or(0.0))
}

async fn inventory_of(link: &GameLink) -> Result<RelicInventory, String> {
    let mut relics = relic_rows(link).await?;
    fill_sockets(link, &mut relics).await?;
    Ok(RelicInventory {
        relics,
        stones: stone_rows(link).await?,
        basalt: basalt(link).await?,
        starstones: starstones(link).await?,
    })
}

/// READ — everything the Relics page shows: the account's relics with their
/// gem slots, its gems, Basalt per rank and Starstones.
#[tauri::command]
pub async fn relic_inventory(link: State<'_, GameLink>) -> Result<RelicInventory, String> {
    inventory_of(&link).await
}

// ── writes ─────────────────────────────────────────────────────────────────

/// What a level up or rank up did, read back off the account.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelicChange {
    pub before: OwnedRelic,
    pub after: OwnedRelic,
    pub starstones_spent: f64,
}

fn gone(id: i64) -> String {
    UiMsg::new(app_messages::RELIC_GONE).with("id", id).into_rejection()
}

fn find(relics: &[OwnedRelic], id: i64) -> Result<OwnedRelic, String> {
    relics.iter().find(|r| r.id == id).cloned().ok_or_else(|| gone(id))
}

/// Polls the relic until `changed` holds, or the shared read-back window
/// ([`crate::leveling::read_back`]) runs out.
async fn read_back(
    link: &GameLink,
    id: i64,
    changed: impl Fn(&OwnedRelic) -> bool,
) -> Result<OwnedRelic, String> {
    crate::leveling::read_back(|| async {
        let now = find(&relic_rows(link).await?, id)?;
        Ok(changed(&now).then_some(now))
    })
    .await?
    .ok_or_else(|| err_msg(app_messages::RELIC_DID_NOT_CHANGE))
}

/// Why a level up the game would refuse is refused here, or `None`.
fn level_refusal(relic: &OwnedRelic, to: i64, starstones: f64) -> Option<String> {
    let rules = rules();
    let top = rules.top_level(relic.rank);
    if to <= relic.level || to > top {
        return Some(
            UiMsg::new(app_messages::RELIC_LEVEL_OUT_OF_RANGE)
                .with("from", relic.level)
                .with("top", top)
                .with("target", to)
                .into_rejection(),
        );
    }
    let need = rules.level_cost(relic.level, to);
    (need > starstones).then(|| {
        UiMsg::new(app_messages::RELIC_SHORT_OF_STARSTONES)
            .with("need", need)
            .with("have", starstones)
            .into_rejection()
    })
}

/// GAME — levels relic `relic_id` up to `to_level` in one dispatch, Starstones
/// only (levelling never fails). Checked first, read back after.
#[tauri::command]
pub async fn relic_level_up(
    link: State<'_, GameLink>,
    relic_id: i64,
    to_level: i64,
) -> Result<RelicChange, String> {
    level_up(&link, relic_id, to_level).await
}

async fn level_up(link: &GameLink, relic_id: i64, to_level: i64) -> Result<RelicChange, String> {
    let before = find(&relic_rows(link).await?, relic_id)?;
    let held = starstones(link).await?;
    if let Some(refusal) = level_refusal(&before, to_level, held) {
        return Err(refusal);
    }
    let r = &surface().relics;
    let specs = format!(
        "new:{}(){{{}=i:{relic_id};{}=i:{}}}",
        r.level_up_dto,
        r.level_up_relic_field,
        r.level_up_count_field,
        to_level - before.level
    );
    link.game_command_specs(&r.level_up_command, &specs).await.map_err(link_rejection)?;
    let after = read_back(link, relic_id, |now| now.level != before.level).await?;
    let spent = held - starstones(link).await?;
    Ok(RelicChange { before, after, starstones_spent: spent })
}

/// Why a rank up the game would refuse is refused here, or `None` — the
/// game's own client checks (`RelicExtensions.Assert*`), plus one of ours: a
/// food relic holding gems is refused unless `lose_gems`, as the command
/// destroys them with it.
fn rank_refusal(
    relics: &[OwnedRelic],
    relic: &OwnedRelic,
    materials: &[i64],
    basalt: i64,
    basalt_held: &[i64],
    lose_gems: bool,
) -> Option<String> {
    let rules = rules();
    if relic.rank >= rules.top_rank() {
        return Some(err_msg(app_messages::RELIC_AT_TOP_RANK));
    }
    let top = rules.top_level(relic.rank);
    if relic.level < top {
        return Some(
            UiMsg::new(app_messages::RELIC_NOT_AT_TOP_LEVEL)
                .with("top", top)
                .with("level", relic.level)
                .into_rejection(),
        );
    }
    let got = materials.len() as i64 + basalt;
    // A negative Basalt count would let extra relics make up the total.
    if basalt < 0 || got != relic.rank {
        return Some(
            UiMsg::new(app_messages::RELIC_WRONG_ITEM_COUNT)
                .with("need", relic.rank)
                .with("got", got)
                .into_rejection(),
        );
    }
    let unfit = |id: i64, reason: &str| {
        Some(
            UiMsg::new(app_messages::RELIC_FOOD_UNFIT)
                .with("id", id)
                .with("reason", reason)
                .into_rejection(),
        )
    };
    let mut seen = HashSet::new();
    for &id in materials {
        if id == relic.id {
            return unfit(id, "the-relic-itself");
        }
        if !seen.insert(id) {
            return unfit(id, "listed-twice");
        }
        let Some(food) = relics.iter().find(|r| r.id == id) else {
            return Some(gone(id));
        };
        if food.equipped {
            return unfit(id, "equipped");
        }
        if food.rank != relic.rank {
            return unfit(id, "wrong-rank");
        }
        if !lose_gems && food.sockets.iter().any(|s| s.stone_id.is_some()) {
            return unfit(id, "holds-gems");
        }
    }
    let have = basalt_held.get((relic.rank - 1) as usize).copied().unwrap_or(0);
    (basalt > have).then(|| {
        UiMsg::new(app_messages::RELIC_SHORT_OF_BASALT)
            .with("need", basalt)
            .with("rank", relic.rank)
            .with("have", have)
            .into_rejection()
    })
}

/// GAME — ranks relic `relic_id` up with the relics `material_ids` and
/// `basalt` Basalt of its rank (together exactly its rank's count). The food
/// relics are used up; their gems go with them, so a food relic holding gems
/// is refused unless `lose_gems`. Checked first, read back after.
#[tauri::command]
pub async fn relic_rank_up(
    link: State<'_, GameLink>,
    relic_id: i64,
    material_ids: Vec<i64>,
    basalt: i64,
    lose_gems: bool,
) -> Result<RelicChange, String> {
    rank_up(&link, relic_id, &material_ids, basalt, lose_gems).await
}

async fn rank_up(
    link: &GameLink,
    relic_id: i64,
    materials: &[i64],
    basalt_count: i64,
    lose_gems: bool,
) -> Result<RelicChange, String> {
    let mut relics = relic_rows(link).await?;
    fill_sockets(link, &mut relics).await?;
    let before = find(&relics, relic_id)?;
    let held = basalt(link).await?;
    if let Some(refusal) = rank_refusal(&relics, &before, materials, basalt_count, &held, lose_gems)
    {
        return Err(refusal);
    }
    let r = &surface().relics;
    let ids = materials.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
    let specs = format!(
        "new:{}(){{{}=i:{relic_id};{}=new:{}(ints:{ids});{}=i:{basalt_count}}}",
        r.rank_up_dto,
        r.rank_up_relic_field,
        r.rank_up_materials_field,
        r.int_list_type,
        r.rank_up_basalt_field
    );
    link.game_command_specs(&r.rank_up_command, &specs).await.map_err(link_rejection)?;
    let mut after = read_back(link, relic_id, |now| now.rank != before.rank).await?;
    after.sockets = before.sockets.clone();
    Ok(RelicChange { before, after, starstones_spent: 0.0 })
}

// ── ticking for sale in the game ───────────────────────────────────────────

/// Which tab of the game's relic storage.
#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum StorageKind {
    Relics,
    Stones,
}

impl StorageKind {
    fn tab(self) -> i64 {
        let t = surface().relics.storage_tabs;
        match self {
            StorageKind::Relics => t.relics,
            StorageKind::Stones => t.stones,
        }
    }
    /// This tab's entry of a per-tab SSOT path pair.
    fn of(self, paths: &RelicTabPaths) -> &str {
        match self {
            StorageKind::Relics => &paths.relics,
            StorageKind::Stones => &paths.stones,
        }
    }
    fn tab_path(self) -> String {
        let r = &surface().relics;
        format!("{}/{}", r.storage_context_path, self.of(&r.tab_paths))
    }
}

fn dialog() -> &'static str {
    &surface().checkroom.dialog
}

async fn dialog_open(link: &GameLink) -> bool {
    crate::souls::dialog_open(link, dialog()).await
}

/// What the game's sell panel holds ticked, and on which tab: a relic id
/// and a gemstone id may be the same number.
#[derive(Debug, Clone, serde::Serialize)]
pub struct TickedNow {
    pub kind: StorageKind,
    pub ids: Vec<i64>,
}

/// The tab the sell panel is on now; None for a value this app does not know.
async fn sell_tab(link: &GameLink) -> Result<Option<StorageKind>, String> {
    let r = &surface().relics;
    let panel = format!("{}/{}", r.storage_context_path, r.sell_panel_path);
    let dump = link.context_inspect(dialog(), Some(&panel)).await.map_err(link_rejection)?;
    let Some(tab) = field_i32(&dump, &r.sell_tab_field) else { return Ok(None) };
    Ok([StorageKind::Relics, StorageKind::Stones].into_iter().find(|k| k.tab() == tab))
}

async fn ticked_now(link: &GameLink) -> Result<Option<TickedNow>, String> {
    let Some(kind) = sell_tab(link).await? else { return Ok(None) };
    Ok(Some(TickedNow { kind, ids: ticked_ids(link).await? }))
}

/// The ids the sell panel holds ticked now. They live in a `List<Int32>`: its
/// size field counts the live ids, its backing array holds them first (read
/// from the array's own dump, `values`; never `#N`, which reads value bytes as
/// a pointer). The array's tail keeps stale ids after an untick.
async fn ticked_ids(link: &GameLink) -> Result<Vec<i64>, String> {
    let r = &surface().relics;
    let list =
        format!("{}/{}/{}", r.storage_context_path, r.sell_panel_path, r.selected_items_field);
    let dump = link.context_inspect(dialog(), Some(&list)).await.map_err(link_rejection)?;
    let size = list_size(&dump, &r.selected_items_size_field);
    if size == 0 {
        return Ok(Vec::new());
    }
    let array = format!("{list}/{}", r.selected_items_array_field);
    let dump = link.context_inspect(dialog(), Some(&array)).await.map_err(link_rejection)?;
    Ok(live_ids(&dump, size))
}

/// A list's live count, its int field `field`; 0 when it is not there (or
/// negative).
fn list_size(dump: &Value, field: &str) -> usize {
    field_i32(dump, field).map_or(0, |n| n.max(0) as usize)
}

/// The first `size` ids of an `Int32[]` dump.
fn live_ids(dump: &Value, size: usize) -> Vec<i64> {
    dump.get("values")
        .and_then(Value::as_array)
        .map(|v| v.iter().take(size).filter_map(Value::as_i64).collect())
        .unwrap_or_default()
}

/// Opens the champion screen's relic storage on `kind`'s tab.
async fn open_storage(link: &GameLink, kind: StorageKind) -> Result<(), String> {
    let r = &surface().relics;
    if !dialog_open(link).await {
        link.navigate(&surface().checkroom.navigation_target).await.map_err(link_rejection)?;
        if !crate::souls::wait_until(|| dialog_open(link)).await {
            return Err(err_msg(app_messages::RELIC_STORAGE_DID_NOT_OPEN));
        }
    }
    let tab = kind.tab();
    link.context_call_args(
        dialog(),
        Some(&r.storage_path),
        &r.open_storage_method,
        &format!("b:true;i:{tab}"),
        None,
    )
    .await
    .map_err(link_rejection)?;
    // An open storage stays on its tab; the switch is what moves it.
    let tabs = format!("{}/{}", r.storage_context_path, r.tabs_context_path);
    link.context_call(dialog(), Some(&tabs), &r.switch_tab_method, Some(&tab.to_string()))
        .await
        .map_err(link_rejection)?;
    Ok(())
}

/// Opens the champion screen's relic storage on `kind`'s tab in sell mode.
async fn open_sell_mode(link: &GameLink, kind: StorageKind) -> Result<(), String> {
    let r = &surface().relics;
    open_storage(link, kind).await?;
    let mode = format!("{}/{}", r.storage_context_path, r.display_mode_path);
    link.context_call_args(dialog(), Some(&mode), &r.enter_sell_mode_method, "b:true", None)
        .await
        .map_err(link_rejection)?;
    link.context_call(dialog(), Some(&r.storage_context_path), &r.apply_sell_mode_method, None)
        .await
        .map_err(link_rejection)?;
    Ok(())
}

/// GAME — opens the game's relic storage on `kind`'s tab in sell mode and
/// sets each of `ids` to `ticked`; every other tick stays. Returns what the
/// sell panel holds ticked afterwards. Nothing is sold: the player presses
/// the game's own Sell.
#[tauri::command]
pub async fn relic_tick_for_sale(
    link: State<'_, GameLink>,
    kind: StorageKind,
    ids: Vec<i64>,
    ticked: bool,
) -> Result<TickedNow, String> {
    tick_for_sale(&link, kind, &ids, ticked).await.map(|ids| TickedNow { kind, ids })
}

async fn tick_for_sale(
    link: &GameLink,
    kind: StorageKind,
    ids: &[i64],
    ticked: bool,
) -> Result<Vec<i64>, String> {
    let r = &surface().relics;
    // The storage may already be open, so no navigation refuses for us: a
    // battle or a Live Arena search or draft is never left for a tick.
    link.refuse_over_battle("relic-tick").await.map_err(link_rejection)?;
    open_sell_mode(link, kind).await?;
    let now: HashSet<i64> = ticked_ids(link).await?.into_iter().collect();
    let holder = format!("{}/{}", kind.tab_path(), r.selection_holder_field);
    // The call toggles: only an id whose state differs is sent. It changes the
    // selection but no tile, so the tab is told per id to repaint it.
    let state = if ticked { r.for_sell_state } else { r.not_selected_state };
    for &id in ids.iter().filter(|id| now.contains(id) != ticked) {
        link.context_call_args(
            dialog(),
            Some(&holder),
            &r.try_select_method,
            &format!("i:{id};i:{};b:true", r.for_sell_state),
            None,
        )
        .await
        .map_err(link_rejection)?;
        link.context_call_args(
            dialog(),
            Some(&kind.tab_path()),
            &r.item_selection_changed_method,
            &format!("i:{id};i:{state}"),
            None,
        )
        .await
        .map_err(link_rejection)?;
    }
    link.context_call(dialog(), Some(&kind.tab_path()), &r.notify_sell_method, None)
        .await
        .map_err(link_rejection)?;
    ticked_ids(link).await
}

/// GAME — shows item `id` in the game: opens the relic storage on
/// `kind`'s tab, turns its Equipped / Socketed filter on, leaves sell mode
/// (its ticks go with it — in sell mode the click would tick instead) and
/// clicks the item, so the champion screen's panel shows it. Changes nothing
/// on the account.
#[tauri::command]
pub async fn relic_show_in_game(
    link: State<'_, GameLink>,
    kind: StorageKind,
    id: i64,
) -> Result<(), String> {
    show_in_game(&link, kind, id).await
}

async fn show_in_game(link: &GameLink, kind: StorageKind, id: i64) -> Result<(), String> {
    let r = &surface().relics;
    link.refuse_over_battle("relic-show").await.map_err(link_rejection)?;
    open_storage(link, kind).await?;
    // A worn relic or a gemstone in a relic is listed only under the
    // storage's Equipped / Socketed filter: turned on, never off.
    let filter = format!("{}/{}", r.storage_context_path, kind.of(&r.equipped_filter_paths));
    let on = link
        .context_call_read(dialog(), Some(&filter), &r.filter_active_method)
        .await
        .map_err(link_rejection)?
        .get("returned")
        .and_then(|v| v.get("bool"))
        .and_then(Value::as_bool)
        == Some(true);
    if !on {
        link.context_call(dialog(), Some(&filter), &r.filter_switch_method, None)
            .await
            .map_err(link_rejection)?;
    }
    let panel = format!("{}/{}", r.storage_context_path, r.sell_panel_path);
    link.context_call(dialog(), Some(&panel), &r.cancel_method, None)
        .await
        .map_err(link_rejection)?;
    link.context_call_args(
        dialog(),
        Some(&kind.tab_path()),
        &r.item_clicked_method,
        &format!("i:{id}"),
        None,
    )
    .await
    .map_err(link_rejection)
    .map(|_| ())
}

/// READ — what the game's relic storage holds ticked for sale now, and on
/// which tab; None while the champion screen is closed or unreadable.
#[tauri::command]
pub async fn relic_ticked_for_sale(link: State<'_, GameLink>) -> Result<Option<TickedNow>, String> {
    if !dialog_open(&link).await {
        return Ok(None);
    }
    Ok(ticked_now(&link).await.ok().flatten())
}

/// GAME — leaves the relic storage's sell mode; the ticks go with it.
#[tauri::command]
pub async fn relic_leave_sell_mode(link: State<'_, GameLink>) -> Result<(), String> {
    if !dialog_open(&link).await {
        return Ok(());
    }
    link.refuse_over_battle("relic-leave-sell").await.map_err(link_rejection)?;
    let r = &surface().relics;
    let panel = format!("{}/{}", r.storage_context_path, r.sell_panel_path);
    link.context_call(dialog(), Some(&panel), &r.cancel_method, None)
        .await
        .map_err(link_rejection)
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The sell panel's ticks: only the first `_size` ids of the backing array
    /// count — an untick leaves the old id behind in the tail.
    #[test]
    fn ticked_ids_stop_at_the_list_size() {
        let r = &surface().relics;
        let list = serde_json::json!({ "fields": [
            { "name": r.selected_items_array_field, "i32": -1 },
            { "name": r.selected_items_size_field, "i32": 2 },
        ]});
        let array = serde_json::json!({ "values": [7, 9, 11, 0] });
        let size = list_size(&list, &r.selected_items_size_field);
        assert_eq!(live_ids(&array, size), vec![7, 9]);
        let empty =
            serde_json::json!({ "fields": [{ "name": r.selected_items_size_field, "i32": 0 }]});
        assert_eq!(list_size(&empty, &r.selected_items_size_field), 0);
    }

    fn relic(id: i64, rank: i64, level: i64) -> OwnedRelic {
        OwnedRelic { id, type_id: 2, rank, level, equipped: false, sockets: Vec::new() }
    }

    /// LIVE, read-only: reads the running game's relics and gems and prints
    /// totals (no ids). Run by hand, never in CI:
    /// `cargo test -p ruestmeister --lib relics::tests::live_inventory -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "reads the live game"]
    async fn live_inventory() {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        let started = std::time::Instant::now();
        let inv = inventory_of(&link).await.expect("read");
        let slots: usize = inv.relics.iter().map(|r| r.sockets.len()).sum();
        let filled: usize =
            inv.relics.iter().flat_map(|r| &r.sockets).filter(|s| s.stone_id.is_some()).count();
        println!(
            "{} relics ({} equipped), {slots} gem slots ({filled} filled), {} gems ({} in a relic), basalt per rank {}, starstones {} — {:?}",
            inv.relics.len(),
            inv.relics.iter().filter(|r| r.equipped).count(),
            inv.stones.len(),
            inv.stones.iter().filter(|s| s.equipped).count(),
            inv.basalt.len(),
            inv.starstones > 0.0,
            started.elapsed()
        );
        assert_eq!(
            filled,
            inv.stones.iter().filter(|s| s.equipped).count(),
            "a filled slot is an equipped gem"
        );
    }

    fn env_i64(name: &str) -> i64 {
        std::env::var(name).unwrap_or_else(|_| panic!("{name}")).parse().expect("a number")
    }

    fn print_change(c: &RelicChange) {
        println!(
            "rank {} -> {}, level {} -> {}, starstones spent {}",
            c.before.rank, c.after.rank, c.before.level, c.after.level, c.starstones_spent
        );
    }

    /// LIVE, WRITES: levels a relic up. By hand only:
    /// `RELIC_ID=<id> TO_LEVEL=<n> cargo test -p ruestmeister --lib relics::tests::live_level_up -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "writes to the live game"]
    async fn live_level_up() {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        match level_up(&link, env_i64("RELIC_ID"), env_i64("TO_LEVEL")).await {
            Ok(c) => print_change(&c),
            Err(e) => println!("refused: {e}"),
        }
    }

    /// LIVE, WRITES: ranks a relic up. By hand only:
    /// `RELIC_ID=<id> MATERIALS=<id,id> BASALT=<n> cargo test -p ruestmeister --lib relics::tests::live_rank_up -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "writes to the live game"]
    async fn live_rank_up() {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        let materials: Vec<i64> = std::env::var("MATERIALS")
            .unwrap_or_default()
            .split(',')
            .filter_map(|s| s.trim().parse().ok())
            .collect();
        match rank_up(&link, env_i64("RELIC_ID"), &materials, env_i64("BASALT"), false).await {
            Ok(c) => print_change(&c),
            Err(e) => println!("refused: {e}"),
        }
    }

    /// LIVE, UI only (nothing sold): ticks ids for sale in the game's relic
    /// storage, or with SHOW=1 shows the first id there; then reads what is ticked.
    /// `KIND=relics|stones IDS=<id,id> TICKED=1|0 [SHOW=1] cargo test -p ruestmeister --lib relics::tests::live_tick -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "drives the live game"]
    async fn live_tick() {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        let kind = match std::env::var("KIND").as_deref() {
            Ok("stones") => StorageKind::Stones,
            _ => StorageKind::Relics,
        };
        let ids: Vec<i64> = std::env::var("IDS")
            .expect("IDS")
            .split(',')
            .filter_map(|s| s.trim().parse().ok())
            .collect();
        let ticked = std::env::var("TICKED").as_deref() != Ok("0");
        if std::env::var("SHOW").is_ok() {
            println!("shown: {:?}", show_in_game(&link, kind, ids[0]).await);
        } else {
            println!("ticked now: {:?}", tick_for_sale(&link, kind, &ids, ticked).await);
        }
        println!("read: {:?}", ticked_now(&link).await);
    }

    #[test]
    fn rules_read_the_corpus() {
        let r = rules();
        assert_eq!(r.top_level(1), 3);
        assert_eq!(r.top_level(5), 15);
        assert_eq!(r.top_rank(), 6);
        assert_eq!(r.level_cost(0, 3), 39.0);
        assert_eq!(r.level_cost(3, 6), 75.0);
        assert!(!r.starstone.is_empty());
        assert_eq!(r.basalt_by_rank.len(), 5);
    }

    #[test]
    fn a_level_up_past_the_rank_or_the_purse_is_refused() {
        let r = relic(1, 1, 0);
        assert!(level_refusal(&r, 3, 100.0).is_none());
        assert!(level_refusal(&r, 4, 1e6).is_some(), "past rank 1's top level");
        assert!(level_refusal(&r, 0, 1e6).is_some(), "not above the relic's own level");
        assert!(level_refusal(&r, 3, 38.0).is_some(), "39 Starstones needed");
    }

    #[test]
    fn a_rank_up_takes_exactly_its_rank_in_fitting_items() {
        let target = relic(10, 2, 6);
        let food = relic(11, 2, 0);
        let with = |food: &OwnedRelic, extra: Vec<OwnedRelic>| {
            let mut v = vec![target.clone(), food.clone()];
            v.extend(extra);
            v
        };
        let all = |extra: Vec<OwnedRelic>| with(&food, extra);
        let basalt = [0, 3, 0, 0, 0];
        assert!(rank_refusal(&all(vec![]), &target, &[11], 1, &basalt, false).is_none());
        assert!(
            rank_refusal(&all(vec![]), &target, &[], 2, &basalt, false).is_none(),
            "Basalt only"
        );
        assert!(rank_refusal(&all(vec![]), &target, &[], 1, &basalt, false).is_some(), "one short");
        let extra = vec![relic(12, 2, 0), relic(13, 2, 0)];
        assert!(
            rank_refusal(&all(extra), &target, &[11, 12, 13], -1, &basalt, false).is_some(),
            "negative Basalt"
        );
        assert!(
            rank_refusal(&all(vec![]), &target, &[11, 11], 0, &basalt, false).is_some(),
            "twice"
        );
        assert!(rank_refusal(&all(vec![]), &target, &[10], 1, &basalt, false).is_some(), "itself");
        assert!(
            rank_refusal(&all(vec![]), &target, &[], 2, &[0, 1, 0, 0, 0], false).is_some(),
            "Basalt short"
        );
        assert!(
            rank_refusal(&all(vec![relic(12, 1, 3)]), &target, &[12], 1, &basalt, false).is_some(),
            "wrong rank"
        );
        let worn = OwnedRelic { equipped: true, ..food.clone() };
        assert!(
            rank_refusal(&with(&worn, vec![]), &target, &[11], 1, &basalt, false).is_some(),
            "equipped"
        );
        let jewelled = OwnedRelic {
            sockets: vec![RelicSocket { shape: "Circle".into(), stone_id: Some(5) }],
            ..food.clone()
        };
        assert!(
            rank_refusal(&with(&jewelled, vec![]), &target, &[11], 1, &basalt, false).is_some(),
            "gems"
        );
        assert!(
            rank_refusal(&with(&jewelled, vec![]), &target, &[11], 1, &basalt, true).is_none(),
            "gems, accepted"
        );
        let low = relic(13, 2, 5);
        assert!(
            rank_refusal(std::slice::from_ref(&low), &low, &[], 2, &basalt, false).is_some(),
            "below top level"
        );
        let top = relic(14, 6, 18);
        assert!(
            rank_refusal(std::slice::from_ref(&top), &top, &[], 6, &basalt, false).is_some(),
            "top rank"
        );
    }
}
