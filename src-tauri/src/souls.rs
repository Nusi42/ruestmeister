//! Ticks and unticks souls in the game's Soul Collection, and picks a
//! champion on its Awaken tab — the Index page's Souls view. A SELECTION
//! only: the Altar of Souls opens on the tab and a slot is pressed beside
//! whatever else is ticked; nothing is sold or awakened (the Sell and Awaken
//! buttons are the game's own, and nothing here presses them). The route is
//! the SSOT's `altarOfSouls` block; read `_altarOfSoulsComment` and
//! `_awakenComment` before changing it.

use appconfig::{app_messages, err_msg, link_rejection};
use autopilot::dump::{field_bool, field_i32};
use gamelink::{surface::surface, GameLink};
use serde_json::Value;
use std::collections::HashMap;
use std::time::{Duration, Instant};
use tauri::State;

/// How long the Altar and its slots get to come up.
const OPEN_WAIT: Duration = Duration::from_secs(10);
const POLL: Duration = Duration::from_millis(250);
/// Slots read per bridge hop.
const CHUNK: usize = 60;
/// More slots than any account holds souls or champions — a walk stops there.
const MAX_SLOTS: usize = 3000;

/// GAME — opens the Altar of Souls on its Soul Collection and ticks one
/// more copy of the soul `soul_id` (the game's soul type id), or with
/// `ticked: false` unticks one. Every other tick stays.
#[tauri::command]
pub async fn select_soul_in_game(
    link: State<'_, GameLink>,
    soul_id: i64,
    ticked: bool,
) -> Result<(), String> {
    select_soul(&link, soul_id, ticked).await
}

async fn select_soul(link: &GameLink, soul_id: i64, ticked: bool) -> Result<(), String> {
    let (list, slots) = collection_slots(link).await?;
    let Some(slot) = slots.iter().find(|s| s.id == soul_id && s.on != ticked) else {
        return Err(err_msg(app_messages::SOUL_NOT_IN_COLLECTION));
    };
    click(link, &list, slot.index, &surface().altar_of_souls.soul_collection.click_method).await
}

/// How many copies of one soul should be ticked.
#[derive(serde::Deserialize, serde::Serialize, Clone, Copy)]
pub struct SoulTarget {
    pub id: i64,
    pub count: i64,
}

/// GAME — opens the Altar of Souls on its Soul Collection and ticks exactly
/// `count` copies of each soul named (0 unticks them all), pressing as few
/// slots as that takes. A soul not named keeps its ticks.
#[tauri::command]
pub async fn set_souls_ticked_in_game(
    link: State<'_, GameLink>,
    targets: Vec<SoulTarget>,
) -> Result<(), String> {
    let (list, slots) = collection_slots(&link).await?;
    let click_method = &surface().altar_of_souls.soul_collection.click_method;
    for i in slots_to_press(&slots, &targets) {
        click(&link, &list, i, click_method).await?;
    }
    Ok(())
}

/// The slots to press so each target soul holds its count of ticks:
/// untick the surplus, tick from the unticked ones — never a slot twice.
fn slots_to_press(slots: &[SoulSlot], targets: &[SoulTarget]) -> Vec<usize> {
    let mut out = Vec::new();
    for t in targets {
        let (on, off): (Vec<&SoulSlot>, Vec<&SoulSlot>) =
            slots.iter().filter(|s| s.id == t.id).partition(|s| s.on);
        let want = t.count.max(0) as usize;
        if on.len() > want {
            out.extend(on[want..].iter().map(|s| s.index));
        } else {
            out.extend(off.iter().take(want - on.len()).map(|s| s.index));
        }
    }
    out
}

/// GAME — opens the Altar of Souls on its Awaken tab and selects the
/// champion `hero_id` (her roster id) there; one already selected is left
/// as it is. Nothing is awakened.
#[tauri::command]
pub async fn select_champ_to_awaken_in_game(
    link: State<'_, GameLink>,
    hero_id: i64,
) -> Result<(), String> {
    select_champ_to_awaken(&link, hero_id).await
}

async fn select_champ_to_awaken(link: &GameLink, hero_id: i64) -> Result<(), String> {
    let a = &surface().altar_of_souls;
    let aw = &a.awaken;
    let tab_path = open_tab(link, "awaken").await?;
    let selected = link
        .context_inspect_quiet(&a.dialog, Some(&format!("{tab_path}/{}", aw.selected_hero_path)))
        .await
        .ok()
        .and_then(|d| field_i32(&d, &aw.hero_id_field));
    if selected == Some(hero_id) {
        return Ok(());
    }
    let list = format!("{tab_path}/{}", aw.heroes_list_path);
    let hero_path = |i: usize| format!("{list}/#{i}/{}", aw.slot_hero_path);
    let started = Instant::now();
    let heroes = loop {
        // An Empty slot holds no hero: it reads as nothing.
        let read = read_list(
            link,
            &a.dialog,
            |i| vec![hero_path(i)],
            |i, read| {
                read.get(&hero_path(i))
                    .and_then(|d| field_i32(d, &aw.hero_id_field))
                    .map(|id| (i, id))
            },
        )
        .await;
        if !read.is_empty() || started.elapsed() >= OPEN_WAIT {
            break read;
        }
        tokio::time::sleep(POLL).await;
    };
    let Some(&(i, _)) = heroes.iter().find(|(_, id)| *id == hero_id) else {
        return Err(err_msg(app_messages::CHAMP_NOT_IN_AWAKEN));
    };
    click(link, &list, i, &aw.click_method).await
}

/// One kind of soul ticked in the game's Soul Collection, and how many.
#[derive(serde::Serialize)]
pub struct TickedSoul {
    pub id: i64,
    pub count: i64,
}

/// READ — what the game's Soul Collection holds ticked now; none while its
/// Altar of Souls is closed.
#[tauri::command]
pub async fn souls_ticked_in_game(link: State<'_, GameLink>) -> Result<Vec<TickedSoul>, String> {
    souls_ticked_in_game_on(&link).await
}

async fn souls_ticked_in_game_on(link: &GameLink) -> Result<Vec<TickedSoul>, String> {
    let a = &surface().altar_of_souls;
    if !dialog_open(link, &a.dialog).await {
        return Ok(Vec::new());
    }
    let path = format!("{}/{}", tab_path("soulCollection")?.1, a.soul_collection.selected_field);
    let dump =
        link.context_inspect_decoded(&a.dialog, Some(&path)).await.map_err(link_rejection)?;
    Ok(ticked_of(&dump))
}

/// The ticked souls in a decoded dictionary dump (`dict.entries`, each cell
/// a decoded Int32).
fn ticked_of(dump: &Value) -> Vec<TickedSoul> {
    let cell = |v: &Value| v.get("m_value").and_then(Value::as_i64);
    dump.pointer("/dict/entries")
        .and_then(Value::as_array)
        .map(|entries| {
            entries
                .iter()
                .filter_map(|e| {
                    let id = cell(e.get("key")?)?;
                    let count = cell(e.get("value")?)?;
                    (count > 0).then_some(TickedSoul { id, count })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// A tab's enum value and its context's path inside the Altar's dialog —
/// the one spelling every press and read goes through.
fn tab_path(name: &str) -> Result<(i64, String), String> {
    let tabs = &surface().altar_of_souls.tabs;
    let tab = *tabs
        .values
        .get(name)
        .ok_or_else(|| appconfig::internal(format!("altarOfSouls.tabs.values has no {name}")))?;
    Ok((tab, format!("{}/{}/#{tab}", tabs.context_path, tabs.items_field)))
}

/// Opens the Altar of Souls (when it is not up yet) on the tab `name`, and
/// answers the tab context's path.
async fn open_tab(link: &GameLink, name: &str) -> Result<String, String> {
    let a = &surface().altar_of_souls;
    if !dialog_open(link, &a.dialog).await {
        link.navigate("altarOfSouls").await.map_err(link_rejection)?;
        if !wait_until(|| dialog_open(link, &a.dialog)).await {
            return Err(err_msg(app_messages::ALTAR_DID_NOT_OPEN));
        }
    }
    let (tab, path) = tab_path(name)?;
    link.context_call(
        &a.dialog,
        Some(&a.tabs.context_path),
        &a.tabs.switch_method,
        Some(&tab.to_string()),
    )
    .await
    .map_err(link_rejection)?;
    Ok(path)
}

async fn click(link: &GameLink, list: &str, index: usize, method: &str) -> Result<(), String> {
    let a = &surface().altar_of_souls;
    link.context_call(&a.dialog, Some(&format!("{list}/#{index}")), method, None)
        .await
        .map_err(link_rejection)
}

/// Whether `dialog` is among the game's open dialogs.
pub(crate) async fn dialog_open(link: &GameLink, dialog: &str) -> bool {
    link.open_dialogs().await.is_ok_and(|open| open.iter().any(|d| d == dialog))
}

/// Polls `check` until it holds, for up to [`OPEN_WAIT`].
pub(crate) async fn wait_until<F, Fut>(mut check: F) -> bool
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = bool>,
{
    let started = Instant::now();
    while started.elapsed() < OPEN_WAIT {
        if check().await {
            return true;
        }
        tokio::time::sleep(POLL).await;
    }
    false
}

/// Walks a list's slots a chunk at a time: `paths` names what to read of
/// slot i, `parse` makes it a row (None: nothing there). The walk ends at
/// the first chunk where no slot parses.
async fn read_list<T>(
    link: &GameLink,
    dialog: &str,
    paths: impl Fn(usize) -> Vec<String>,
    parse: impl Fn(usize, &HashMap<String, Value>) -> Option<T>,
) -> Vec<T> {
    let mut out = Vec::new();
    for start in (0..MAX_SLOTS).step_by(CHUNK) {
        let idx = start..start + CHUNK;
        let all: Vec<String> = idx.clone().flat_map(&paths).collect();
        let Ok(read) = link.context_inspect_many(dialog, &all).await else {
            break;
        };
        let before = out.len();
        out.extend(idx.filter_map(|i| parse(i, &read)));
        if out.len() == before {
            break;
        }
    }
    out
}

/// One Soul Collection slot that holds a soul: its index, soul id and tick.
struct SoulSlot {
    index: usize,
    id: i64,
    on: bool,
}

/// Opens the Soul Collection and reads its slots — each copy of a soul has
/// a slot of its own. Only a slot that HOLDS a soul is answered: the same
/// slot context buys the gem-priced extra slots (`slotTypes`).
async fn collection_slots(link: &GameLink) -> Result<(String, Vec<SoulSlot>), String> {
    let a = &surface().altar_of_souls;
    let sc = &a.soul_collection;
    let list = format!("{}/{}", open_tab(link, "soulCollection").await?, sc.slots_list_path);
    // The soul id is a value-type FIELD: it is read off its parent's dump.
    let (id_parent, id_field) =
        sc.slot_soul_id_path.rsplit_once('/').unwrap_or(("", &sc.slot_soul_id_path));
    let id_path = |i: usize| format!("{list}/#{i}/{id_parent}");
    let type_path = |i: usize| format!("{list}/#{i}/{}", sc.slot_type_path);
    let tick_path = |i: usize| format!("{list}/#{i}/{}", sc.slot_selected_path);
    let used = sc.slot_types.get("used").copied();
    let started = Instant::now();
    // The tab fills its slots a moment after it shows.
    loop {
        let slots = read_list(
            link,
            &a.dialog,
            |i| vec![id_path(i), type_path(i), tick_path(i)],
            |i, read| {
                let id = read.get(&id_path(i)).and_then(|d| field_i32(d, id_field))?;
                let kind =
                    read.get(&type_path(i)).and_then(|d| field_i32(d, &sc.property_value_field));
                // A BoolProperty's backing field is one byte: its i32 hint
                // carries the neighbours' bytes too (`autopilot::dump`).
                let on = read
                    .get(&tick_path(i))
                    .and_then(|d| field_bool(d, &sc.property_value_field))
                    .unwrap_or(false);
                (kind.is_none() || kind == used).then_some(SoulSlot { index: i, id, on })
            },
        )
        .await;
        if !slots.is_empty() || started.elapsed() >= OPEN_WAIT {
            return Ok((list, slots));
        }
        tokio::time::sleep(POLL).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reaching a count presses as few slots as it takes: the surplus of
    /// ticks is unticked, the shortfall ticked from the unticked copies, and
    /// a soul not named is left alone.
    #[test]
    fn the_fewest_slots_are_pressed() {
        let s = |index, id, on| SoulSlot { index, id, on };
        let slots = [s(0, 7, true), s(1, 7, false), s(2, 7, false), s(3, 8, true), s(4, 9, true)];
        let t = |id, count| SoulTarget { id, count };
        assert_eq!(slots_to_press(&slots, &[t(7, 3)]), vec![1, 2]);
        assert_eq!(slots_to_press(&slots, &[t(7, 1)]), Vec::<usize>::new());
        assert_eq!(slots_to_press(&slots, &[t(7, 0), t(8, 0)]), vec![0, 3]);
        // More than are held ticks every copy, and no more.
        assert_eq!(slots_to_press(&slots, &[t(8, 5)]), Vec::<usize>::new());
    }

    /// A slot's numbers are fields of a dump, as the walker prints them (read
    /// live); an error slot reads as nothing, and a tick is the
    /// bool's low byte alone.
    #[test]
    fn slot_fields_read_as_numbers() {
        let soul = serde_json::json!({ "fields": [
            { "name": "HeroName", "type": "StringProperty", "i32": -9 },
            { "name": "<Id>k__BackingField", "type": "Int32", "i32": 15412340 },
        ]});
        assert_eq!(field_i32(&soul, "<Id>k__BackingField"), Some(15412340));
        let value = surface().altar_of_souls.soul_collection.property_value_field.as_str();
        assert_eq!(field_i32(&serde_json::json!({ "error": "no such member" }), value), None);
        let tick = |hint: i64| serde_json::json!({ "fields": [{ "name": value, "i32": hint }] });
        assert_eq!(field_bool(&tick(257), value), Some(true));
        assert_eq!(field_bool(&tick(256), value), Some(false));
    }

    /// The decoded dictionary as the walker printed it live: one 5★ soul
    /// ticked once; an untouched entry (count 0) is no tick.
    #[test]
    fn ticked_souls_read_off_the_decoded_dictionary() {
        let dump = serde_json::json!({ "dict": { "entries": [
            { "key": { "type": "Int32", "decoded": true, "m_value": 15412340 },
              "value": { "type": "Int32", "decoded": true, "m_value": 1 } },
            { "key": { "type": "Int32", "decoded": true, "m_value": 16412340 },
              "value": { "type": "Int32", "decoded": true, "m_value": 0 } },
        ]}});
        let ticked = ticked_of(&dump);
        assert_eq!(ticked.len(), 1);
        assert_eq!((ticked[0].id, ticked[0].count), (15412340, 1));
        assert!(ticked_of(&serde_json::json!({})).is_empty());
    }

    /// LIVE, against the running game — it opens the Altar of Souls and
    /// ticks one more copy of a soul (`UNTICK=1`: unticks one; nothing is
    /// sold), then prints the ticks. Run by hand, never in CI:
    /// `SOUL_ID=<soul type id> cargo test -p ruestmeister --lib souls::tests::live_select -- --ignored --nocapture`
    /// (the bridge's port: `BRIDGE_PORT`, default the shipped one).
    #[tokio::test]
    #[ignore = "drives the live game"]
    async fn live_select() {
        let id: i64 = std::env::var("SOUL_ID").expect("SOUL_ID").parse().expect("a number");
        let port = std::env::var("BRIDGE_PORT")
            .ok()
            .and_then(|p| p.parse().ok())
            .unwrap_or(appconfig::DEFAULT_BRIDGE_PORT);
        let link = GameLink::localhost(port);
        let ticked = std::env::var("UNTICK").is_err();
        select_soul(&link, id, ticked).await.expect("clicked");
        for t in souls_ticked_in_game_on(&link).await.expect("read") {
            println!("ticked {} x{}", t.id, t.count);
        }
    }

    /// LIVE, against the running game — it opens the Altar of Souls on its
    /// Awaken tab and selects one champion (nothing is awakened). Run by
    /// hand, never in CI:
    /// `HERO_ID=<roster id> cargo test -p ruestmeister --lib souls::tests::live_awaken -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "drives the live game"]
    async fn live_awaken() {
        let id: i64 = std::env::var("HERO_ID").expect("HERO_ID").parse().expect("a number");
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        select_champ_to_awaken(&link, id).await.expect("selected");
    }

    /// LIVE, read-only: prints what the game's Soul Collection holds ticked.
    /// `cargo test -p ruestmeister --lib souls::tests::live_ticked -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "reads the live game"]
    async fn live_ticked() {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        let ticked = souls_ticked_in_game_on(&link).await.expect("read");
        for t in &ticked {
            println!("ticked {} x{}", t.id, t.count);
        }
    }
}
