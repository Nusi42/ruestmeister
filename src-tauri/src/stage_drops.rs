//! What one win at an event's stage gives on average, read from the running
//! game: its drops change with each event, so no dump can hold them (SSOT
//! `stageDrops`). The same sums as `scripts/dump-stage-potions.mjs`, which
//! dumps the stages that never change.

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use gamelink::place::region_has_stage;
use gamelink::surface::{surface, GearOdds};
use gamelink::{GameLink, LinkError};
use serde::Serialize;
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StageDrops {
    /// Resources and black-market items by the game's id, as one normal win
    /// gives them on average.
    pub items: BTreeMap<String, f64>,
    /// The silver that win's gear sells for on average; 0 without gear.
    pub gear: i64,
}

/// One event's drops never change: (stage, the event's start) -> its drops.
static READ: Mutex<Option<HashMap<(i64, i64), StageDrops>>> = Mutex::new(None);

/// READ — an event stage's drops while its event runs.
pub async fn event_drops(link: &GameLink, id: i64) -> Option<StageDrops> {
    let region = event_region(id)?;
    let key = (id, autopilot::key_state::event_open(link, region).await?);
    let held = READ.lock().ok()?.as_ref().and_then(|m| m.get(&key).cloned());
    if held.is_some() {
        return held;
    }
    let drops = match read_drops(link, id).await {
        Ok(d) => d,
        Err(e) => {
            log::warn!("drops of stage {id}: {e}");
            return None;
        }
    };
    // No event stage gives nothing: that is a read the game was not ready for,
    // and kept it would stand until the app restarts.
    if drops.items.is_empty() && drops.gear == 0 {
        return None;
    }
    READ.lock().ok()?.get_or_insert_default().insert(key, drops.clone());
    Some(drops)
}

/// The event region a stage is in.
fn event_region(id: i64) -> Option<&'static str> {
    let windows = &surface().areas.lifetime_results.event_windows;
    windows.keys().map(String::as_str).find(|r| region_has_stage(r, id))
}

fn num(row: &Map<String, Value>, name: &str) -> f64 {
    row.get(name).and_then(Value::as_f64).unwrap_or(0.0)
}

/// How many a row gives when it is drawn.
fn count(row: &Map<String, Value>) -> f64 {
    let d = &surface().stage_drops;
    (num(row, &d.min) + num(row, &d.max)) / 2.0
}

/// The resource or item a row gives; None for gear and champions.
fn item_of(row: &Map<String, Value>) -> Option<&str> {
    let d = &surface().stage_drops;
    let kind = row.get(&d.kind)?.as_str()?;
    let field = if kind == d.resource_type {
        &d.resource
    } else if kind == d.item_type {
        &d.item
    } else {
        return None;
    };
    row.get(field)?.as_str()
}

/// A drop table's rows with the chance of each: its weight out of them all.
fn chances(rows: Vec<Map<String, Value>>) -> Vec<(Map<String, Value>, f64)> {
    let d = &surface().stage_drops;
    let rows: Vec<_> = rows
        .into_iter()
        .filter(|r| r.get(&d.temporary).and_then(Value::as_bool) != Some(true))
        .collect();
    let sum: f64 = rows.iter().map(|r| num(r, &d.weight)).sum();
    rows.into_iter()
        .map(|r| {
            let chance = num(&r, &d.weight) / sum;
            (r, chance)
        })
        .collect()
}

/// A stage without the list gives nothing from it.
async fn rows(link: &GameLink, path: &str) -> Result<Vec<Map<String, Value>>, LinkError> {
    match link.appmodel_items(path).await {
        Err(LinkError::Rejected { .. }) => Ok(Vec::new()),
        r => r,
    }
}

async fn read_drops(link: &GameLink, id: i64) -> Result<StageDrops, LinkError> {
    let d = &surface().stage_drops;
    let stage = format!("{}.{id}", surface().price.stage_path);
    let mut items = BTreeMap::new();
    let mut add = |row: &Map<String, Value>, chance: f64| {
        if let Some(item) = item_of(row) {
            *items.entry(item.to_owned()).or_insert(0.0) += chance * count(row);
        }
    };
    let mut gear = 0.0;
    for (row, chance) in chances(rows(link, &format!("{stage}.{}", d.list)).await?) {
        add(&row, chance);
        let kind = row.get(&d.kind).and_then(Value::as_str).unwrap_or_default();
        if let Some(odds) = d.gear.kinds.get(kind) {
            gear += chance * count(&row) * average_sale(link, &stage, odds).await?;
        }
    }
    // Here each row stands alone, its weight the chance.
    for row in rows(link, &format!("{stage}.{}", d.every_win)).await? {
        if row.get(&d.temporary).and_then(Value::as_bool) != Some(true) {
            add(&row, num(&row, &d.weight));
        }
    }
    Ok(StageDrops { items, gear: gear.round() as i64 })
}

/// Slot, rank, rarity and set of the piece the factors are taken against.
const PIECE: [i64; 4] = [6, 6, 1, 0];

/// The price is a product of one factor each (SSOT), so its average is the
/// product of theirs, each taken against `PIECE`.
async fn average_sale(link: &GameLink, stage: &str, odds: &GearOdds) -> Result<f64, LinkError> {
    let base = sell_price(link, PIECE).await?;
    let mut silver = base;
    for (part, list) in [&odds.slot, &odds.rank, &odds.rarity, &odds.set].into_iter().enumerate() {
        let raw = match link.appmodel_inspect_quiet(&format!("{stage}.{list}")).await {
            // No set table: gear of no set.
            Err(LinkError::Rejected { .. }) if part == 3 => continue,
            r => r?,
        };
        let weights: Vec<(i64, f64)> = crate::leveling::entries_of(&raw)
            .into_iter()
            .filter_map(|(k, w)| Some((k.as_i64()?, w as f64)))
            .collect();
        if weights.is_empty() {
            continue;
        }
        let sum: f64 = weights.iter().map(|(_, w)| w).sum();
        let mut mean = 0.0;
        for (key, w) in weights {
            let mut piece = PIECE;
            piece[part] = key;
            mean += w / sum * sell_price(link, piece).await? / base;
        }
        silver *= mean;
    }
    Ok(silver)
}

/// What the game pays for a piece, by its own calculators.
async fn sell_price(link: &GameLink, piece: [i64; 4]) -> Result<f64, LinkError> {
    let g = &surface().stage_drops.gear;
    let [slot, rank, rarity, set] = piece;
    let price = ask(link, &g.price_method, &[slot, rank, rarity, set]).await?;
    Ok(ask(link, &g.sell_method, &[price, rank]).await? as f64)
}

async fn ask(link: &GameLink, method: &str, args: &[i64]) -> Result<i64, LinkError> {
    let s = surface();
    let mut specs = vec![format!("ap:{}", s.stage_drops.gear.data_path)];
    specs.extend(args.iter().map(|a| format!("i:{a}")));
    let specs: Vec<&str> = specs.iter().map(String::as_str).collect();
    let raw = link
        .call_static_args_quiet(&s.stat_oracle.artifact_extensions_type, method, &specs)
        .await?;
    raw.get("returned").and_then(Value::as_i64).ok_or_else(|| LinkError::Rejected {
        endpoint: "/call-static".into(),
        message: format!("{method} answered no number"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_event_stage_is_known_by_its_region() {
        assert_eq!(event_region(2189001), Some("EventDungeon"));
        // Dragon's Lair: open all the time.
        assert_eq!(event_region(2069001), None);
    }

    #[test]
    fn a_weight_is_out_of_the_rows_that_count() {
        let d = &surface().stage_drops;
        let row = |weight: i64, extra: bool| {
            let mut r = Map::new();
            r.insert(d.weight.clone(), weight.into());
            r.insert(d.temporary.clone(), extra.into());
            r
        };
        let read = chances(vec![row(30, false), row(10, false), row(60, true)]);
        assert_eq!(read.iter().map(|(_, c)| *c).collect::<Vec<_>>(), [0.75, 0.25]);
    }

    /// Against the running game: `cargo test -p ruestmeister live_drops -- --ignored --nocapture`.
    /// Read only. A stage in `stage-potions.json` must give the same numbers.
    #[tokio::test]
    #[ignore = "needs the running game"]
    async fn live_drops() {
        let link = GameLink::new("http://localhost:42790".to_owned());
        println!("event open: {:?}", autopilot::key_state::event_open(&link, "EventDungeon").await);
        for id in [2069025, 2189001, 2189030] {
            let at = std::time::Instant::now();
            println!("{id}: {:?} in {:?}", read_drops(&link, id).await, at.elapsed());
        }
    }
}
