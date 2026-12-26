//! The gear panel's SELL MODE — staging pieces for sale the way a player
//! ticks them, so the game's own Sell button finishes the job.
//!
//! This is the selling counterpart of [`crate::checkroom`]: the app puts
//! ticks on pieces and stops; the silver total, the "Are you sure" box and
//! the sale itself stay the player's. The direct `sell.command`
//! (`GameLink::sell_artifacts`) sells outright with no confirmation and is
//! deliberately NOT what the Gear screen drives.
//!
//! **This flow never sells.** `SellArtifactsContext` carries `OnSellClick`
//! (the Sell button) and `SelectAll`; neither is called from here. The one
//! panel command it does press is Cancel (`cancelCommand`), which clears the
//! ticks and sells nothing.
//!
//! The shape is SYNC, not add: [`sync`] makes the game's ticks for one family
//! EQUAL the wanted set — a piece ticked in game but no longer wanted is
//! unticked (unselecting in the app removes it from the
//! in-game list). The Stage buttons and the Mirror toggle are the same call.
//!
//! Facts that shape every step (probed live, recorded in the SSOT's
//! `_sellScreenComment`): sell mode is PER TAB and a tab switch drops every
//! tick and the Equipped filter; only the active tab's lists are populated;
//! items are addressed by CONTEXT OBJECT and found by id in the tab's groups,
//! skipping stub cells; the click is a TOGGLE, so a mark is read before it is
//! clicked; worn pieces appear only with the Equipped filter on.
//!
//! All names come from the SSOT (`sellScreen.*`, plus `checkroom.*` for the
//! champion-screen preconditions).

use crate::checkroom::{
    await_bool, await_champion_screen, await_until, ensure_gear_panel, read_bool, selected_hero,
    set_checkroom, SkippedPiece, CONFIRM_TIMEOUT, SETTLE,
};
use crate::dump::{field_bool, field_i32_masked as field_i32, field_i64, list_len};
use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{GameLink, LinkError, LinkResult};
use std::collections::{HashMap, HashSet};
use std::time::Duration;
use tokio::time::sleep;

fn rejected(m: UiMsg) -> LinkError {
    crate::refused("sell-stage", m)
}

/// Which of the gear panel's two sellable tabs a round works on. Sell mode
/// is per tab, so a round is one family — never both.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Family {
    Artifacts,
    Accessories,
}

/// The wire spelling (`artifacts` / `accessories`) parsed back — the smoke's
/// verbs take it. Delegates to serde so the names are spelled once, on the
/// enum, and a third family is one variant away.
impl std::str::FromStr for Family {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        serde_json::from_value(serde_json::Value::String(s.to_owned()))
            .map_err(|_| format!("not a gear family: '{s}'"))
    }
}

impl Family {
    fn tab_index(self) -> i64 {
        let tabs = &surface().sell_screen.tabs;
        match self {
            Family::Artifacts => tabs.artifacts,
            Family::Accessories => tabs.accessories,
        }
    }
    fn from_tab_index(index: i64) -> Option<Family> {
        let tabs = &surface().sell_screen.tabs;
        if index == tabs.artifacts {
            Some(Family::Artifacts)
        } else if index == tabs.accessories {
            Some(Family::Accessories)
        } else {
            None
        }
    }
}

/// What a sync did — the frontend reports this verbatim.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SellStageReport {
    pub family: Family,
    /// Champion whose gear panel was used (any will do; the lists are global).
    pub hero_id: i64,
    /// Pieces the game now shows ticked, of the wanted set.
    pub staged: Vec<i64>,
    /// Pieces this sync took the tick OFF (ticked in game, not wanted).
    pub unstaged: Vec<i64>,
    /// Wanted pieces that did not get a tick, each with its reason.
    pub skipped: Vec<SkippedPiece>,
    /// The panel's own numbers after the sync.
    pub count: i64,
    pub price_silver: i64,
    /// True when the sync needed the Equipped filter — a wanted piece was
    /// not in the storage-only list, so it is worn. Reports the filter's
    /// resulting STATE, whether or not this sync had to switch it on.
    pub equipped_filter_on: bool,
    /// True when sell mode had to be entered (it was off, or on the other tab).
    pub entered_sell_mode: bool,
}

/// Where the game stands — what the Mirror toggle polls to notice the player
/// pressing Sell or Cancel, or leaving the screen.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SellStatus {
    /// The champion screen with its gear panel is up.
    pub panel_open: bool,
    /// Sell mode is on (the panel is visible).
    pub sell_mode: bool,
    /// The tab sell mode is on for, when it is on.
    pub family: Option<Family>,
    pub count: i64,
    pub price_silver: i64,
    /// The piece the player has tapped in the gear panel, when a piece's
    /// info panel is showing — what Mirror selects in the Gear screen while
    /// the game is NOT in sell mode. Read whenever the panel is open (it is
    /// two cheap probes); None with nothing tapped or in sell mode.
    pub selected_artifact_id: Option<i64>,
}

/// Reads an `IntProperty`'s payload at `path`.
async fn read_i32(link: &GameLink, path: &str) -> Option<i64> {
    let ck = &surface().checkroom;
    let dump = link.context_inspect(&ck.dialog, Some(path)).await.ok()?;
    field_i32(&dump, &ck.property_value_field)
}

/// Reads a `LongProperty`'s payload at `path` — the full 64 bits.
async fn read_i64(link: &GameLink, path: &str) -> Option<i64> {
    let ck = &surface().checkroom;
    let dump = link.context_inspect(&ck.dialog, Some(path)).await.ok()?;
    field_i64(&dump, &ck.property_value_field)
}

/// One sellable item as the tab lists it.
#[derive(Debug, Clone)]
struct Item {
    path: String,
    ticked: bool,
}

/// Where one piece sits in the inventory tab, as a context path — the handle
/// a click needs. `None` when that tab does not list it (it is equipped, on
/// the other tab, or not owned).
///
/// Exported because the UPGRADE driver reaches a storage piece exactly the way
/// this screen does — same groups, same id path, same stub rule — and a second
/// walk of the same tree is a second place for the stub rule to be forgotten.
pub async fn find_item(link: &GameLink, family: Family, artifact_id: i64) -> Option<String> {
    ensure_tab(link, family).await.ok()?;
    let wanted = HashSet::from([artifact_id]);
    walk_items(link, family, Read::Wanted, &wanted, &[])
        .await
        .ok()?
        .get(&artifact_id)
        .map(|item| item.path.clone())
}

/// How much of a tab a walk reads. Every cell costs bridge round trips (the
/// batch is a GET, so a few dozen cells fill a request line), and the
/// artifacts tab holds thousands: a walk reads only what its caller needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Read {
    /// Every cell with its tick — a sync unticks what it does not want, so
    /// it has to see the whole tab.
    Everything,
    /// Paths only, and only until every wanted id has one — what showing or
    /// upgrading a piece needs. A cell's tick is not read (`Item::ticked`
    /// is false), and the walk stops at the group that completes the set.
    Wanted,
}

/// Where the app expects a piece to sit: its set, and for an accessory its
/// faction lock (the HeroFraction value, 0 = unrestricted). A hint ORDERS
/// the walk — the piece's own group first, its set sub-group first within
/// it — and never narrows it: a miss reads on past the group, so it costs
/// time, not the answer. See the SSOT's `_groupKeyComment`.
#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupHint {
    pub set: i64,
    pub faction: i64,
}

/// The accessory group key, unpacked (faction low 32 bits, set high 32).
fn accessory_key(dump: &serde_json::Value) -> Option<(i64, i64)> {
    let key = field_i64(dump, &surface().sell_screen.items.accessory_group_key_field)?;
    Some((key & 0xFFFF_FFFF, key >> 32))
}

/// Which of `paths` — group contexts, or a property under each — answer
/// `matches` by their dump, read in one batch.
async fn find_groups(
    link: &GameLink,
    paths: &[String],
    matches: impl Fn(&serde_json::Value) -> bool,
) -> LinkResult<Vec<bool>> {
    let ck = &surface().checkroom;
    let got = link.context_inspect_many(&ck.dialog, paths).await?;
    Ok(paths.iter().map(|p| got.get(p).is_some_and(&matches)).collect())
}

/// Moves the groups `hints` name to the front of `groups`, in their order;
/// answers how many led.
async fn lead_groups(
    link: &GameLink,
    family: Family,
    groups: &mut Vec<String>,
    hints: &[GroupHint],
) -> LinkResult<usize> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    let leads = match family {
        Family::Artifacts => {
            let sets: HashSet<i64> = hints.iter().map(|h| h.set).collect();
            let paths: Vec<String> = groups
                .iter()
                .map(|g| format!("{g}/{}", ss.items.artifact_group_set_path))
                .collect();
            find_groups(link, &paths, |d| {
                field_i32(d, &ck.property_value_field).is_some_and(|set| sets.contains(&set))
            })
            .await?
        }
        Family::Accessories => {
            let factions: HashSet<i64> = hints.iter().map(|h| h.faction).collect();
            find_groups(link, groups, |d| {
                accessory_key(d).is_some_and(|(faction, _)| factions.contains(&faction))
            })
            .await?
        }
    };
    let (led, rest): (Vec<_>, Vec<_>) =
        std::mem::take(groups).into_iter().zip(leads).partition(|(_, lead)| *lead);
    let count = led.len();
    groups.extend(led.into_iter().chain(rest).map(|(g, _)| g));
    Ok(count)
}

/// The group paths of a family's tab — the artifact tab groups by SET, the
/// accessory tab by FACTION (the champion's own first, then the rest).
async fn group_paths(link: &GameLink, family: Family) -> LinkResult<Vec<String>> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    let tab = format!("{}/{}/#{}", ss.tabs.context_path, ss.tabs.items_field, family.tab_index());
    let mut groups = Vec::new();
    let list = match family {
        Family::Artifacts => format!("{tab}/{}", ss.items.artifact_groups_path),
        Family::Accessories => {
            groups.push(format!("{tab}/{}", ss.items.accessory_main_group_path));
            format!("{tab}/{}", ss.items.accessory_other_groups_path)
        }
    };
    let dump = link.context_inspect(&ck.dialog, Some(&list)).await?;
    for i in 0..list_len(&dump) {
        groups.push(format!("{list}/#{i}"));
    }
    Ok(groups)
}

/// Every real (non-stub) item the active tab lists, per group in the tab's
/// own order — with its current tick under [`Read::Everything`], up to the
/// wanted ids under [`Read::Wanted`]. The list sizes ride ONE batch, the
/// cells one batch per group (the tab is thousands of cells, and the batch
/// chunks itself by request-line budget, so the cells are the walk's whole
/// cost — measured: 61 set groups, 4,460 items, one hop per
/// group plus one per ~14 cells). A group whose list cannot be read is
/// reported with no items rather than dropped, so a listing shows it.
async fn walk_groups(
    link: &GameLink,
    family: Family,
    read: Read,
    wanted: &HashSet<i64>,
    hints: &[GroupHint],
) -> LinkResult<Vec<(String, Vec<(i64, Item)>)>> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    let mut groups = group_paths(link, family).await?;
    let led =
        if hints.is_empty() { 0 } else { lead_groups(link, family, &mut groups, hints).await? };
    // An accessory faction group lists its set-less pieces itself and its
    // SET pieces one level down, a sub-group per set (probed live:
    // two set-62 rings were in `SubGroups/#0/InventoryItems`
    // while the group's own list was empty). So a group is one item list,
    // plus one per sub-group — the sub-group lists read in one batch.
    let mut lists = Vec::new();
    if family == Family::Accessories {
        let subs: Vec<String> =
            groups.iter().map(|g| format!("{g}/{}", ss.items.accessory_sub_groups_path)).collect();
        let got = link.context_inspect_many(&ck.dialog, &subs).await?;
        let sub_groups: Vec<Vec<String>> = subs
            .iter()
            .map(|sub| {
                (0..got.get(sub).map(list_len).unwrap_or(0))
                    .map(|s| format!("{sub}/#{s}"))
                    .collect()
            })
            .collect();
        // Within the led groups, the hinted SET sub-groups lead too — their
        // keys read in one batch — and go before a group's own (set-less)
        // list, since a hinted set means a set piece.
        let sets: HashSet<i64> = hints.iter().map(|h| h.set).filter(|&s| s != 0).collect();
        let led_subs: Vec<String> = sub_groups[..led].concat();
        let mut set_leads: HashSet<String> = HashSet::new();
        if !led_subs.is_empty() && !sets.is_empty() {
            let leads = find_groups(link, &led_subs, |d| {
                accessory_key(d).is_some_and(|(_, set)| sets.contains(&set))
            })
            .await?;
            set_leads.extend(led_subs.into_iter().zip(leads).filter(|(_, l)| *l).map(|(g, _)| g));
        }
        for (group, subs) in groups.iter().zip(&sub_groups) {
            let list_of = |g: &String| format!("{g}/{}", ss.items.group_items_path);
            lists.extend(subs.iter().filter(|g| set_leads.contains(*g)).map(list_of));
            lists.push(list_of(group));
            lists.extend(subs.iter().filter(|g| !set_leads.contains(*g)).map(list_of));
        }
    } else {
        lists.extend(groups.iter().map(|g| format!("{g}/{}", ss.items.group_items_path)));
    }
    let sizes = link.context_inspect_many(&ck.dialog, &lists).await?;

    // Every cell of the tab in the tab's order, as (list index, cell index):
    // the walk reads them in WINDOWS that span lists, so a tab of many small
    // lists (the accessory tab: a faction group and a sub-group per set,
    // three rings apiece) is not a hop per list. The window is the unit the
    // early exit checks; the transport chunks a window by request budget.
    let cells: Vec<(usize, i64)> = lists
        .iter()
        .enumerate()
        .flat_map(|(l, list)| (0..sizes.get(list).map(list_len).unwrap_or(0)).map(move |j| (l, j)))
        .collect();
    let cell = |(l, j): (usize, i64), field: &str| format!("{}/#{j}/{field}", lists[l]);
    let mut out: Vec<(String, Vec<(i64, Item)>)> =
        lists.iter().map(|list| (list.clone(), Vec::new())).collect();
    let mut missing: HashSet<i64> = wanted.clone();
    for window in cells.chunks(WALK_WINDOW_CELLS) {
        if read == Read::Wanted && !wanted.is_empty() && missing.is_empty() {
            break;
        }
        let mut paths = Vec::new();
        for &at in window {
            paths.push(cell(at, &ss.items.id_path));
            paths.push(cell(at, &ss.items.stub_field));
            if read == Read::Everything {
                paths.push(cell(at, &ss.items.sell_mark_field));
            }
        }
        let got = link.context_inspect_many(&ck.dialog, &paths).await?;
        for &at in window {
            // A stub is padding that repeats a neighbour's id — never an item.
            let stub = got
                .get(&cell(at, &ss.items.stub_field))
                .and_then(|d| field_bool(d, &ck.property_value_field))
                .unwrap_or(true);
            if stub {
                continue;
            }
            let id = got
                .get(&cell(at, &ss.items.id_path))
                .and_then(|d| field_i32(d, &ss.items.id_field))
                .filter(|&id| id > 0);
            let ticked = got
                .get(&cell(at, &ss.items.sell_mark_field))
                .and_then(|d| field_bool(d, &ck.property_value_field))
                .unwrap_or(false);
            if let Some(id) = id {
                missing.remove(&id);
                let (l, j) = at;
                out[l].1.push((id, Item { path: format!("{}/#{j}", lists[l]), ticked }));
            }
        }
    }
    Ok(out)
}

/// Cells per walk window — about two transport chunks of three-path cells,
/// so an early exit wastes at most that much, and a tab of tiny lists still
/// reads dozens of them per hop.
const WALK_WINDOW_CELLS: usize = 48;

/// The same, flat by artifact id — what a sync or a show resolves through.
async fn walk_items(
    link: &GameLink,
    family: Family,
    read: Read,
    wanted: &HashSet<i64>,
    hints: &[GroupHint],
) -> LinkResult<HashMap<i64, Item>> {
    let mut out = HashMap::new();
    for (_, items) in walk_groups(link, family, read, wanted, hints).await? {
        for (id, item) in items {
            out.entry(id).or_insert(item);
        }
    }
    Ok(out)
}

/// What a family's tab lists right now — the diagnostic behind the smoke's
/// `list` verb, for a piece a sync or a show reports as not listed: which
/// groups the tab has, what each holds, and where the two filters stand.
#[derive(Debug)]
pub struct TabListing {
    pub family: Family,
    pub equipped_filter: Option<bool>,
    pub storage_filter: Option<bool>,
    /// Group path → the ids it lists (stubs skipped), in the tab's order.
    pub groups: Vec<(String, Vec<i64>)>,
}

/// Reads [`TabListing`] for `family`, bringing the panel and the tab up
/// like a round does and touching nothing else.
pub async fn listing(link: &GameLink, family: Family) -> LinkResult<TabListing> {
    let ss = &surface().sell_screen;
    ensure_panel(link).await?;
    ensure_tab(link, family).await?;
    let groups = walk_groups(link, family, Read::Everything, &HashSet::new(), &[])
        .await?
        .into_iter()
        .map(|(group, items)| (group, items.into_iter().map(|(id, _)| id).collect()))
        .collect();
    Ok(TabListing {
        family,
        equipped_filter: read_bool(link, &ss.equipped_filter.active_path).await,
        storage_filter: read_bool(link, &ss.storage_filter.active_path).await,
        groups,
    })
}

/// Brings the champion screen up with its gear panel, on whichever champion
/// is there — the sell lists are global, so any will do.
async fn ensure_panel(link: &GameLink) -> LinkResult<i64> {
    let ck = &surface().checkroom;
    if selected_hero(link).await.is_none() {
        link.navigate(&ck.navigation_target).await?;
        if !await_champion_screen(link).await {
            return Err(rejected(UiMsg::new(app_messages::CHAMPION_SCREEN_DID_NOT_OPEN)));
        }
    }
    let hero = selected_hero(link)
        .await
        .ok_or_else(|| rejected(UiMsg::new(app_messages::CHAMPION_SCREEN_EMPTY)))?;
    ensure_gear_panel(link).await?;
    // The fitting room and sell mode exclude each other on screen.
    set_checkroom(link, false).await?;
    Ok(hero)
}

/// Puts the panel on `family`'s tab. A switch LEAVES sell mode and drops the
/// ticks, which is fine: the caller re-enters and re-syncs after.
async fn ensure_tab(link: &GameLink, family: Family) -> LinkResult<bool> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    let want = family.tab_index();
    if read_i32(link, &ss.tabs.index_path).await == Some(want) {
        return Ok(false);
    }
    link.context_call(
        &ck.dialog,
        Some(&ss.tabs.context_path),
        &ss.tabs.switch_method,
        Some(&want.to_string()),
    )
    .await?;
    let switched = await_until(CONFIRM_TIMEOUT, || async {
        read_i32(link, &ss.tabs.index_path).await == Some(want)
    })
    .await;
    if !switched {
        return Err(rejected(UiMsg::new(app_messages::GEAR_TAB_WOULD_NOT_SWITCH)));
    }
    sleep(SETTLE).await;
    Ok(true)
}

/// Switches sell mode on via the panel's own Sell button, when it is off.
async fn ensure_sell_mode(link: &GameLink) -> LinkResult<bool> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    if read_bool(link, &ss.panel.visible_path).await == Some(true) {
        return Ok(false);
    }
    if read_bool(link, &ss.button.enabled_path).await == Some(false) {
        return Err(rejected(UiMsg::new(app_messages::SELL_BUTTON_DEAD)));
    }
    // Activate is a TOGGLE, not "turn on": a button left lit with the panel
    // gone (the panel's own Cancel leaves it so) needs a press to unlight
    // before the press that opens.
    if read_bool(link, &ss.button.active_path).await == Some(true) {
        link.context_call(&ck.dialog, Some(&ss.button.path), &ss.button.activate_method, None)
            .await?;
        sleep(SETTLE).await;
    }
    link.context_call(&ck.dialog, Some(&ss.button.path), &ss.button.activate_method, None).await?;
    if !await_bool(link, &ss.panel.visible_path, true).await {
        return Err(rejected(UiMsg::new(app_messages::SELL_MODE_WOULD_NOT_START)));
    }
    sleep(SETTLE).await;
    Ok(true)
}

/// Switches the Equipped filter on, when it is off — the game only lists
/// worn gear with it on — and then Storage back on, because activating
/// Equipped switches Storage OFF (verified live; a storage piece
/// went missing from the list until Storage was re-activated). The filters'
/// own `Activate` is what the checkboxes press; the panel's
/// `ToggleEquippedItems` did nothing live.
async fn ensure_equipped_filter(link: &GameLink) -> LinkResult<bool> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    let mut acted = false;
    if read_bool(link, &ss.equipped_filter.active_path).await != Some(true) {
        link.context_call(
            &ck.dialog,
            Some(&ss.equipped_filter.path),
            &ss.equipped_filter.activate_method,
            None,
        )
        .await?;
        if !await_bool(link, &ss.equipped_filter.active_path, true).await {
            return Err(rejected(UiMsg::new(app_messages::SELL_SHOW_EQUIPPED)));
        }
        acted = true;
    }
    if read_bool(link, &ss.storage_filter.active_path).await != Some(true) {
        link.context_call(
            &ck.dialog,
            Some(&ss.storage_filter.path),
            &ss.storage_filter.activate_method,
            None,
        )
        .await?;
        if !await_bool(link, &ss.storage_filter.active_path, true).await {
            return Err(rejected(UiMsg::new(app_messages::SELL_SHOW_STORAGE)));
        }
        acted = true;
    }
    if acted {
        // A filter change REBUILDS the tab's lists; a walk in that window
        // reads a half-built group. Longer than the command settle.
        sleep(FILTER_REBUILD).await;
    }
    Ok(acted)
}

/// How long the tab takes to rebuild its groups after a filter change.
const FILTER_REBUILD: Duration = Duration::from_millis(600);

async fn panel_numbers(link: &GameLink) -> (i64, i64) {
    let ss = &surface().sell_screen;
    (
        read_i32(link, &ss.panel.count_path).await.unwrap_or(0),
        read_i64(link, &ss.panel.price_silver_path).await.unwrap_or(0),
    )
}

/// The tab's items, widened to worn gear when a wanted piece is not in the
/// storage list. Storage first; the Equipped filter only on a miss — it
/// widens the list, and a round that never needs it leaves the player's own
/// filter state alone. The flag reports the filter's resulting STATE, not
/// whether a click was needed: a player who left Equipped on is staging
/// worn gear just the same, and the report's warning is the only thing that
/// says so.
async fn locate(
    link: &GameLink,
    family: Family,
    wanted: &HashSet<i64>,
    read: Read,
    hints: &[GroupHint],
) -> LinkResult<(HashMap<i64, Item>, bool)> {
    let mut items = walk_items(link, family, read, wanted, hints).await?;
    if wanted.iter().all(|id| items.contains_key(id)) {
        return Ok((items, false));
    }
    if ensure_equipped_filter(link).await? {
        items = walk_items(link, family, read, wanted, hints).await?;
    }
    Ok((items, true))
}

/// The tap a player makes on a cell — a toggle in sell mode, an info panel
/// outside it.
async fn click_item(link: &GameLink, item: &Item) -> LinkResult<()> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    link.context_call_obj(
        &ck.dialog,
        Some(&ss.items.click_context_path),
        &ss.items.click_method,
        &item.path,
    )
    .await?;
    Ok(())
}

/// What a round learned about a tab, kept between rounds by the app: the
/// path of every cell it read, which pieces it left ticked, and where the
/// Equipped filter stood. The next sync on the same tab reads ONE number —
/// the panel's own tick count — and when it matches what was left, clicks
/// only the difference against the remembered paths, each re-read first (a
/// cell that no longer carries the piece expected means the lists moved,
/// and the round walks instead). Sell mode entered, a tab switched, a count
/// that disagrees, the Equipped filter moved (it REBUILDS the lists, so
/// every remembered path went with it), a wanted piece it never saw: the
/// tab is walked again.
///
/// Only a WHOLE-tab walk ([`Read::Everything`]) may be remembered. A
/// [`Read::Wanted`] walk stops at the group that completes its set, so its
/// map is a prefix of the tab: a piece ticked outside it would be invisible
/// to the next round, which would neither untick it nor report it.
#[derive(Debug, Clone)]
pub struct TabCache {
    family: Family,
    items: HashMap<i64, Item>,
    ticked: HashSet<i64>,
    equipped_filter_on: bool,
    /// The vault's modification counter when this was built. A SALE (or an
    /// upgrade, or anything else that writes gear) moves it, and a sale
    /// removes rows: the lists close up, so every remembered path now names a
    /// DIFFERENT piece. The tick count cannot see that — after a sale the game
    /// shows 0 ticked and so does the cache, which is exactly agreement — so
    /// without this the next round replayed a map full of sold pieces and
    /// clicked "untick" onto whatever had shifted into their cells, taking the
    /// player's fresh selection off one piece at a time.
    ///
    /// `None` when the probe did not resolve, which counts as "changed": a
    /// redundant walk is slow, a stale one is wrong.
    revision: Option<i64>,
}

impl TabCache {
    fn remember(
        family: Family,
        items: &HashMap<i64, Item>,
        equipped_filter_on: bool,
        revision: Option<i64>,
    ) -> Self {
        let ticked = items.iter().filter(|(_, i)| i.ticked).map(|(id, _)| *id).collect();
        TabCache { family, items: items.clone(), ticked, equipped_filter_on, revision }
    }

    /// Whether this cache still describes the tab in front of us — the whole
    /// decision, in one place so it can be tested without a game.
    ///
    /// Every clause is a way the remembered PATHS can have stopped naming the
    /// pieces they were built from:
    ///   · a different family, or sell mode (re)entered — a tab switch drops
    ///     every tick and rebuilds the lists;
    ///   · the VAULT moved — a sale removes rows and the lists close up. The
    ///     tick count cannot see this: after a sale the game shows 0 ticked
    ///     and so does the cache. An unreadable revision on either side counts
    ///     as moved (see `vault_revision`);
    ///   · the tick count disagrees — something ticked outside this driver;
    ///   · the Equipped filter moved — it REBUILDS the lists;
    ///   · a wanted piece was never seen, so there is no path for it.
    fn describes(
        &self,
        family: Family,
        entered_sell_mode: bool,
        revision: Option<i64>,
        count: i64,
        filter_on: bool,
        wanted: &HashSet<i64>,
    ) -> bool {
        self.family == family
            && !entered_sell_mode
            && revision.is_some()
            && revision == self.revision
            && count == self.ticked.len() as i64
            && filter_on == self.equipped_filter_on
            && wanted.iter().all(|id| self.items.contains_key(id))
    }
}

/// The vault's modification counter — the SSOT's `artifactUpdatedVersion`,
/// the same signal the store sync's change probe leads on. Compared for
/// INEQUALITY only: a server push resets it downwards, so "greater than"
/// would go blind for good (see the SSOT's `_syncRevisionComment`).
///
/// `None` on an unresolved probe, and a `None` on either side counts as
/// changed — the cache is an optimisation, and losing it costs one walk.
async fn vault_revision(link: &GameLink) -> Option<i64> {
    let path = &surface().paths.artifact_updated_version;
    let probes = link.probe_many(path).await.ok()?;
    probes
        .get(path.as_str())
        .filter(|p| p.resolved)
        .and_then(|p| p.value.as_ref())
        .and_then(serde_json::Value::as_i64)
}

/// Whether every cell of `ids` still carries the piece remembered at its
/// path — one batch, read before a click lands on a cell that moved and
/// before a remembered tick is reported as this round's own.
async fn cells_hold(link: &GameLink, items: &HashMap<i64, Item>, ids: &[i64]) -> LinkResult<bool> {
    if ids.is_empty() {
        return Ok(true);
    }
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    let paths: Vec<String> =
        ids.iter().map(|id| format!("{}/{}", items[id].path, ss.items.id_path)).collect();
    let got = link.context_inspect_many(&ck.dialog, &paths).await?;
    Ok(ids.iter().zip(&paths).all(|(id, path)| {
        got.get(path).and_then(|d| field_i32(d, &ss.items.id_field)) == Some(*id)
    }))
}

/// Makes the game's ticks for `family` equal `wanted`.
///
/// Pieces of the OTHER family in `wanted` are the caller's to hold back — a
/// round is one tab. A wanted piece the tab does not list (inbox gear, a
/// piece of the other family) is reported skipped, never guessed at.
/// `hints` say where the wanted pieces sit (their groups lead the walk);
/// `cache` is the tab as the last round left it — see [`TabCache`].
pub async fn sync(
    link: &GameLink,
    family: Family,
    wanted: &[i64],
    hints: &HashMap<i64, GroupHint>,
    cache: &mut Option<TabCache>,
) -> LinkResult<SellStageReport> {
    let wanted: HashSet<i64> = wanted.iter().copied().collect();
    let hints: Vec<GroupHint> = wanted.iter().filter_map(|id| hints.get(id).copied()).collect();

    let hero_id = ensure_panel(link).await?;
    let switched = ensure_tab(link, family).await?;
    let entered_sell_mode = ensure_sell_mode(link).await? || switched;
    let count = read_status(link).await?.count;
    // Where the Equipped filter stands NOW — the report's "these are worn"
    // warning is a safety line, so it is read from the game every round and
    // never replayed from the cache. It also guards the cache: a filter
    // change REBUILDS the tab's lists, so every remembered path moved.
    let ss = &surface().sell_screen;
    let filter_on = read_bool(link, &ss.equipped_filter.active_path).await == Some(true);

    // The tab as remembered, when the game agrees nothing moved there since.
    // Peeked, not taken: a failed re-read below must not cost the cache.
    //
    // The VAULT's revision leads: a sale removes rows and the lists close up,
    // so every remembered path names a different piece — and the tick count
    // cannot see it, since a sale leaves the game at 0 ticked and the cache
    // agrees. Compared for inequality, and an unreadable probe on either side
    // means "walk" (see `vault_revision`).
    let revision = vault_revision(link).await;
    let usable = cache.as_ref().is_some_and(|c| {
        c.describes(family, entered_sell_mode, revision, count, filter_on, &wanted)
    });
    let mut walked = None;
    if usable {
        let c = cache.as_ref().expect("checked by `usable`");
        let mut items = c.items.clone();
        for (id, item) in items.iter_mut() {
            item.ticked = c.ticked.contains(id);
        }
        // Every cell this round rests on: the ones about to be clicked
        // (ticked but unwanted, wanted but unticked) and the wanted ones it
        // would otherwise report staged on the cache's word alone — which
        // together is simply "ticked, or wanted". One batch either way.
        let checking: Vec<i64> = items
            .iter()
            .filter(|(id, item)| item.ticked || wanted.contains(id))
            .map(|(id, _)| *id)
            .collect();
        if cells_hold(link, &items, &checking).await? {
            walked = Some(items);
        }
    }
    // A walk that reads the whole tab is the only one worth remembering —
    // see [`TabCache`]. A `Read::Wanted` walk answers this round and stops.
    let mut whole_tab = true;
    let (mut items, widened) = match walked {
        Some(known) => (known, false),
        // Nothing ticked: only the wanted pieces matter, and their groups
        // lead. Otherwise every tick has to be seen, to untick.
        None if count == 0 => {
            whole_tab = false;
            locate(link, family, &wanted, Read::Wanted, &hints).await?
        }
        None => locate(link, family, &wanted, Read::Everything, &hints).await?,
    };
    // The filter's resulting STATE, not whether this round moved it: a
    // player who left Equipped on is staging worn gear just the same, and
    // the report's warning is the only thing that says so.
    let equipped_filter_on = filter_on || widened;

    // Click only where the game disagrees — the click is a toggle.
    let mut unstaged = Vec::new();
    let mut clicked = Vec::new();
    let mut ids: Vec<i64> = items.keys().copied().collect();
    ids.sort_unstable();
    for id in ids {
        let item = &items[&id];
        let want = wanted.contains(&id);
        if item.ticked == want {
            continue;
        }
        click_item(link, item).await?;
        sleep(SETTLE).await;
        clicked.push(id);
        if !want {
            unstaged.push(id);
        }
    }

    // ONE verification read of the clicked cells' marks — the game is the
    // authority on what is ticked, and those are the cells that moved. (A
    // whole second walk of the tab cost as much as the first.)
    if !clicked.is_empty() {
        let ck = &surface().checkroom;
        let marks: Vec<(i64, String)> = clicked
            .iter()
            .map(|&id| (id, format!("{}/{}", items[&id].path, ss.items.sell_mark_field)))
            .collect();
        let paths: Vec<String> = marks.iter().map(|(_, path)| path.clone()).collect();
        let got = link.context_inspect_many(&ck.dialog, &paths).await?;
        for (id, path) in &marks {
            let ticked = got
                .get(path)
                .and_then(|d| field_bool(d, &ck.property_value_field))
                .unwrap_or(false);
            if let Some(item) = items.get_mut(id) {
                item.ticked = ticked;
            }
        }
    }
    let mut staged = Vec::new();
    let mut skipped = Vec::new();
    for &id in &wanted {
        match items.get(&id) {
            Some(item) if item.ticked => staged.push(id),
            Some(_) => skipped.push(SkippedPiece {
                artifact_id: id,
                reason: UiMsg::new(app_messages::SELL_NOT_TICKED),
            }),
            None => skipped.push(SkippedPiece {
                artifact_id: id,
                reason: UiMsg::new(app_messages::PIECE_NOT_IN_TAB),
            }),
        }
    }
    staged.sort_unstable();
    skipped.sort_by_key(|s| s.artifact_id);
    // Stamped with the revision this round READ, not a fresh one: ticking is
    // client-side UI state and writes nothing (the pending-push dictionary
    // only moves when the player's own Sell button does), so the vault has not
    // changed under us. Re-probing here would only risk catching an unrelated
    // write mid-round and throwing away a cache that is still good.
    *cache = if whole_tab {
        Some(TabCache::remember(family, &items, equipped_filter_on, revision))
    } else {
        None
    };
    let (count, price_silver) = panel_numbers(link).await;

    Ok(SellStageReport {
        family,
        hero_id,
        staged,
        unstaged,
        skipped,
        count,
        price_silver,
        equipped_filter_on,
        entered_sell_mode,
    })
}

/// The panel's Cancel: every tick off, nothing sold, sell mode left. The Sell
/// button stays lit after the panel's own Cancel, so it is toggled back too —
/// leaving the screen exactly as a player's Cancel does.
pub async fn cancel(link: &GameLink, cache: &mut Option<TabCache>) -> LinkResult<()> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    // Every tick is about to go; the next round sees the tab afresh.
    *cache = None;
    if read_bool(link, &ss.panel.visible_path).await == Some(true) {
        link.context_call(&ck.dialog, Some(&ss.panel.path), &ss.panel.cancel_command, None).await?;
        if !await_bool(link, &ss.panel.visible_path, false).await {
            return Err(rejected(UiMsg::new(app_messages::SELL_MODE_WOULD_NOT_END)));
        }
        sleep(SETTLE).await;
    }
    if read_bool(link, &ss.button.active_path).await == Some(true) {
        link.context_call(&ck.dialog, Some(&ss.button.path), &ss.button.activate_method, None)
            .await?;
        await_bool(link, &ss.button.active_path, false).await;
    }
    Ok(())
}

/// [`SellStatus`] with nothing up — what an unreachable screen reads as.
const CLOSED: SellStatus = SellStatus {
    panel_open: false,
    sell_mode: false,
    family: None,
    count: 0,
    price_silver: 0,
    selected_artifact_id: None,
};

/// Where the game stands, read-only. Mirror polls this twice a second, so
/// every flag rides ONE batched request — a main-thread hop per flag was
/// five to ten hops a second for as long as the toggle stayed on. A read
/// that fails is a closed screen: the poll's next read answers.
pub async fn status(link: &GameLink) -> SellStatus {
    read_status(link).await.unwrap_or(CLOSED)
}

/// The same, with a failed read kept as the error — for a driver that must
/// not act on a guess (a click in sell mode ticks).
async fn read_status(link: &GameLink) -> LinkResult<SellStatus> {
    let ss = &surface().sell_screen;
    let ck = &surface().checkroom;
    let sp = &ss.selected_piece;
    let closed = CLOSED;
    let paths = [
        ck.inventory_visible_path.clone(),
        ss.panel.visible_path.clone(),
        ss.tabs.index_path.clone(),
        ss.panel.count_path.clone(),
        ss.panel.price_silver_path.clone(),
        sp.storage_panel_visible_path.clone(),
        sp.storage_panel_is_artifact_path.clone(),
        sp.equipped_panel_visible_path.clone(),
    ];
    let got = link.context_inspect_many(&ck.dialog, &paths).await?;
    let flag = |path: &str| {
        got.get(path).and_then(|d| field_bool(d, &ck.property_value_field)) == Some(true)
    };
    let panel_open = flag(&ck.inventory_visible_path);
    if !panel_open {
        return Ok(closed);
    }
    let sell_mode = flag(&ss.panel.visible_path);
    if sell_mode {
        let family = got
            .get(&ss.tabs.index_path)
            .and_then(|d| field_i32(d, &ck.property_value_field))
            .and_then(Family::from_tab_index);
        let count = got
            .get(&ss.panel.count_path)
            .and_then(|d| field_i32(d, &ck.property_value_field))
            .unwrap_or(0);
        let price_silver = got
            .get(&ss.panel.price_silver_path)
            .and_then(|d| field_i64(d, &ck.property_value_field))
            .unwrap_or(0);
        return Ok(SellStatus { panel_open, sell_mode, family, count, price_silver, ..closed });
    }
    // Not selling: the piece whose info panel is up, if any.
    let mut selected_artifact_id = None;
    if let Some(panel) = shown_panel(flag) {
        selected_artifact_id = read_shown_id(link, panel).await;
    }
    Ok(SellStatus { panel_open, selected_artifact_id, ..closed })
}

/// The two info panels a tapped piece can open.
#[derive(Clone, Copy)]
enum PiecePanel {
    /// A storage tap's panel — it shows glyphs and stones too.
    Storage,
    /// A worn piece's panel (the Equipped filter's list, or a champion slot).
    Worn,
}

/// Which panel is showing a piece, from the visibility flags of one read.
/// Whichever is VISIBLE answers: a hidden panel keeps the artifact it last
/// showed (verified live), so an id is only ever read off a
/// visible panel — and off the storage panel only when it says it holds an
/// artifact.
fn shown_panel(flag: impl Fn(&str) -> bool) -> Option<PiecePanel> {
    let sp = &surface().sell_screen.selected_piece;
    if flag(&sp.storage_panel_visible_path) {
        flag(&sp.storage_panel_is_artifact_path).then_some(PiecePanel::Storage)
    } else if flag(&sp.equipped_panel_visible_path) {
        Some(PiecePanel::Worn)
    } else {
        None
    }
}

/// The artifact id `panel` shows.
async fn read_shown_id(link: &GameLink, panel: PiecePanel) -> Option<i64> {
    let sp = &surface().sell_screen.selected_piece;
    let ck = &surface().checkroom;
    let path = match panel {
        PiecePanel::Storage => &sp.storage_panel_artifact_path,
        PiecePanel::Worn => &sp.equipped_panel_artifact_path,
    };
    let dump = link.context_inspect(&ck.dialog, Some(path)).await.ok()?;
    field_i32(&dump, &sp.id_field).filter(|&id| id > 0)
}

/// Opens `artifact_id`'s info panel in the gear panel — Mirror's app → game
/// half OUTSIDE sell mode (the piece selected in the
/// Gear screen is shown in the game). The click is the one a player's tap
/// makes (the SSOT's `items.clickMethod`); in sell mode that same click
/// TICKS the piece, so this refuses there rather than staging something
/// behind the user's back — and refuses just the same when sell mode cannot
/// be read, since a guess that is wrong ticks. Verified by reading the panel
/// back — the game is the authority on what it shows — so a click that
/// opened nothing is an error the toggle wears, never a silent miss.
pub async fn show(
    link: &GameLink,
    family: Family,
    artifact_id: i64,
    hint: Option<GroupHint>,
) -> LinkResult<()> {
    ensure_panel(link).await?;
    let before = read_status(link).await?;
    if before.sell_mode {
        return Err(rejected(UiMsg::new(app_messages::SELL_MODE_ON)));
    }
    if before.selected_artifact_id == Some(artifact_id) {
        return Ok(());
    }
    ensure_tab(link, family).await?;
    let (items, _) =
        locate(link, family, &HashSet::from([artifact_id]), Read::Wanted, hint.as_slice()).await?;
    let Some(item) = items.get(&artifact_id) else {
        return Err(rejected(UiMsg::new(app_messages::PIECE_NOT_IN_TAB)));
    };
    click_item(link, item).await?;
    let opened = await_until(CONFIRM_TIMEOUT, || async {
        status(link).await.selected_artifact_id == Some(artifact_id)
    })
    .await;
    if !opened {
        return Err(rejected(UiMsg::new(app_messages::PIECE_DID_NOT_OPEN)));
    }
    Ok(())
}

/// Brings the game to `family`'s sell screen WITHOUT touching a tick, and
/// reports what is ticked there — Mirror finding the player in sell mode
/// with nothing selected in the app takes their own ticks over rather than
/// clicking them all off (a sync with an empty wanted set would).
pub async fn adopt(
    link: &GameLink,
    family: Family,
    cache: &mut Option<TabCache>,
) -> LinkResult<Vec<i64>> {
    ensure_panel(link).await?;
    ensure_tab(link, family).await?;
    ensure_sell_mode(link).await?;
    // Read BEFORE the walk: a write landing while the tab is being read would
    // otherwise be stamped as already seen, and the stale cache would survive.
    let revision = vault_revision(link).await;
    let items = walk_items(link, family, Read::Everything, &HashSet::new(), &[]).await?;
    // A whole tab read with its ticks — exactly what the next sync wants.
    let ss = &surface().sell_screen;
    let equipped_on = read_bool(link, &ss.equipped_filter.active_path).await == Some(true);
    *cache = Some(TabCache::remember(family, &items, equipped_on, revision));
    let mut ticked: Vec<i64> = items.iter().filter(|(_, i)| i.ticked).map(|(id, _)| *id).collect();
    ticked.sort_unstable();
    Ok(ticked)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A cache built from a tab holding `ids`, none ticked, at `revision`.
    fn cache_of(ids: &[i64], revision: Option<i64>) -> TabCache {
        let items = ids
            .iter()
            .map(|&id| (id, Item { path: format!("group/#{id}"), ticked: false }))
            .collect();
        TabCache::remember(Family::Accessories, &items, false, revision)
    }

    /// The reported bug: after selling in game, the next round
    /// replayed a cache full of pieces that no longer exist. A sale removes
    /// rows and the lists close up, so every remembered path names a DIFFERENT
    /// piece — and the tick count cannot see it, because a sale leaves the game
    /// at 0 ticked and the cache agrees. The clicks then landed on whatever had
    /// shifted into those cells, taking the fresh selection off one at a time.
    #[test]
    fn a_sale_invalidates_the_cache_even_though_the_tick_counts_agree() {
        let cache = cache_of(&[1, 2, 3], Some(7));
        let wanted = HashSet::from([1]);
        // Nothing else moved: same family, same filter, no re-entry, and the
        // tick counts DO agree (0 == 0) — the old gate's every clause passes.
        assert!(
            cache.describes(Family::Accessories, false, Some(7), 0, false, &wanted),
            "an untouched vault must keep the cache, or every round walks the tab",
        );
        // The sale is visible ONLY in the revision.
        assert!(
            !cache.describes(Family::Accessories, false, Some(8), 0, false, &wanted),
            "a vault write must drop the cache: the remembered paths have moved",
        );
    }

    /// A server push RESETS the counter downwards (the SSOT's
    /// `_syncRevisionComment`), so the test is inequality, never growth.
    #[test]
    fn a_revision_that_went_backwards_still_invalidates() {
        let cache = cache_of(&[1], Some(7));
        let wanted = HashSet::from([1]);
        assert!(!cache.describes(Family::Accessories, false, Some(4), 0, false, &wanted));
    }

    /// An unreadable probe is "changed": a redundant walk is slow, a stale one
    /// is wrong. That holds whichever side failed to read.
    #[test]
    fn an_unreadable_revision_is_never_a_match() {
        let wanted = HashSet::from([1]);
        assert!(!cache_of(&[1], Some(7)).describes(
            Family::Accessories,
            false,
            None,
            0,
            false,
            &wanted
        ));
        assert!(!cache_of(&[1], None).describes(
            Family::Accessories,
            false,
            None,
            0,
            false,
            &wanted
        ));
    }

    /// The clauses that were already there, kept honest.
    #[test]
    fn the_other_ways_a_tab_stops_matching() {
        let cache = cache_of(&[1, 2], Some(7));
        let wanted = HashSet::from([1]);
        let ok = |f, entered, count, filter, w: &HashSet<i64>| {
            cache.describes(f, entered, Some(7), count, filter, w)
        };
        assert!(ok(Family::Accessories, false, 0, false, &wanted), "the baseline matches");
        assert!(!ok(Family::Artifacts, false, 0, false, &wanted), "other tab");
        assert!(!ok(Family::Accessories, true, 0, false, &wanted), "sell mode re-entered");
        assert!(!ok(Family::Accessories, false, 1, false, &wanted), "ticked outside the driver");
        assert!(!ok(Family::Accessories, false, 0, true, &wanted), "Equipped filter moved");
        assert!(
            !ok(Family::Accessories, false, 0, false, &HashSet::from([99])),
            "a wanted piece the cache never saw has no path",
        );
    }
}
