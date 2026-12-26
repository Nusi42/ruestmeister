//! THE CURSED CITY for a routine's key leg (SSOT `keyLegs._cursedCityComment`,
//! docs/reference/data/cursed-city.md): what is won this rotation, the keys,
//! which stages hold Amius's keys, and opening one stage's champion picker.
//!
//! Progress and the key stages are model reads; only a stage's picker
//! needs the map, so only it navigates.

use std::collections::BTreeMap;

use gamelink::surface::{surface, KeyLegsCityMap};
use gamelink::{call_returned, place, BatchOp, GameLink, LinkResult};
use serde::Serialize;

use crate::dungeon::{open_screen, set_dropdown, wait_for};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CityState {
    pub keys: f64,
    /// Keys Amius needs: one per key stage won.
    pub keys_required: i64,
    /// Every Cursed City stage won this rotation, either difficulty, Amius too.
    pub passed: Vec<i64>,
    /// Difficulty (corpus key) → the stages holding Amius's keys this
    /// rotation; empty when the rotation's record will not read.
    pub key_stages: BTreeMap<String, Vec<i64>>,
}

fn city() -> &'static gamelink::surface::KeyLegsCursedCity {
    &surface().key_legs.cursed_city
}

/// Every ladder of the city in the corpus: each district's (Amius's too)
/// stage ids per difficulty.
fn city_ladders() -> impl Iterator<Item = Vec<i64>> {
    let c = city();
    place::regions_of_area(&c.area)
        .into_iter()
        .flat_map(|r| c.map.difficulty_of.keys().map(move |d| place::ladder_stage_ids(r, d)))
}

/// Every stage of the city in the corpus, both difficulties, Amius too.
fn city_stage_ids() -> Vec<i64> {
    city_ladders().flatten().collect()
}

/// READ — the city's state; None when the city cannot be read at all.
pub async fn read(link: &GameLink) -> Option<CityState> {
    let c = city();
    let ids = city_stage_ids();
    // One hop for all ~200 stages (a hop waits a frame; one each was ~7 s).
    let mut ops: Vec<BatchOp> = ids
        .iter()
        .map(|id| BatchOp::call(&c.stages, &c.is_passed, Some(&id.to_string())))
        .collect();
    ops.push(BatchOp::call(&c.stages, &c.keys_required, None));
    let replies = link.batch(&ops).await.ok()?;
    let keys_required = call_returned(replies.last()?)?.parse().ok()?;
    let passed = ids
        .iter()
        .zip(&replies)
        .filter(|(_, r)| call_returned(r).as_deref() == Some("True"))
        .map(|(id, _)| *id)
        .collect();
    let res = link.inspect_members(&surface().paths.resources_root).await.ok()?;
    let keys = res.get(&c.keys).and_then(serde_json::Value::as_f64).unwrap_or(0.0);
    let key_stages = key_stages(link).await;
    Some(CityState { keys, keys_required, passed, key_stages })
}

/// The tile a stage's NAME points at: `Levels/<prefix><number>`.
fn named_tile(m: &KeyLegsCityMap, region: &str, n: usize) -> Option<String> {
    Some(format!("{}/{}{n}", m.tiles, m.tile_prefix.get(region)?))
}

async fn tile_stage(link: &GameLink, tile: &str) -> Option<i64> {
    let m = &city().map;
    link.ui_probe_int(tile, &m.tile_stage, &m.stage_id).await
}

/// The map tile that holds stage `id` (position `n` of `region`): the one its
/// name points at, checked by stage id — the game names Cobblemarket 24's
/// tile S24 — else the same number under every prefix and its twin, else
/// every tile. None when no tile holds it.
async fn tile_of(link: &GameLink, region: &str, n: usize, id: i64) -> Option<String> {
    let m = &city().map;
    let named = named_tile(m, region, n)?;
    if tile_stage(link, &named).await == Some(id) {
        return Some(named);
    }
    // ponytail: a sequential scan, ~35 ms a probe; only a lying name gets here.
    let most = city_ladders().map(|ids| ids.len()).max().unwrap_or(n);
    let numbers = std::iter::once(n).chain((1..=most).filter(move |&k| k != n));
    for k in numbers {
        for p in m.tile_prefix.values() {
            for nth in 0..2 {
                let tile = format!("{}/{p}{k}[{nth}]", m.tiles);
                if tile_stage(link, &tile).await == Some(id) {
                    return Some(tile);
                }
            }
        }
    }
    None
}

/// WRITE (a screen) — puts the open map on `difficulty` and waits until its
/// tiles show it (the first stage's tile holds that difficulty's first id).
/// False when the switch did not take.
async fn set_difficulty(link: &GameLink, difficulty: &str) -> LinkResult<bool> {
    let c = city();
    let m = &c.map;
    let Some(&want) = m.difficulty_of.get(difficulty) else { return Ok(false) };
    if set_dropdown(link, &m.hud, &m.selected, &m.read, &m.set, want).await? {
        link.context_call(&m.hud, None, &m.changed, None).await?;
    }
    let now = || async { link.context_read_int(&m.hud, Some(&m.selected), &m.read).await };
    let first = place::regions_of_area(&c.area).into_iter().next().unwrap_or_default();
    let (Some(tile), Some(&id)) =
        (named_tile(m, first, 1), place::ladder_stage_ids(first, difficulty).first())
    else {
        return Ok(false);
    };
    Ok(wait_for(|| async {
        now().await == Some(want) && tile_stage(link, &tile).await == Some(id)
    })
    .await)
}

/// The stages holding Amius's keys, by difficulty — the rotation's record,
/// read through its static getter (SSOT `keyLegs.cursedCity._rotationComment`).
/// A difficulty's ids are the ones its corpus ladders hold.
async fn key_stages(link: &GameLink) -> BTreeMap<String, Vec<i64>> {
    let hold = GameLink::hold_name("cursedCityRotation");
    let r = &city().rotation;
    let ids = match link.call_static_hold(&r.type_name, &r.get, &hold).await {
        Ok(_) => link
            .context_inspect(&format!("@held:{hold}"), Some(&r.key_stages))
            .await
            .ok()
            .and_then(|v| {
                v.get("values")?.as_array().map(|a| a.iter().filter_map(|x| x.as_i64()).collect())
            })
            .unwrap_or_default(),
        Err(_) => Vec::new(),
    };
    let _ = link.held_drop(&hold).await;
    let c = city();
    let regions = place::regions_of_area(&c.area);
    c.map
        .difficulty_of
        .keys()
        .map(|d| {
            let ladder: Vec<i64> =
                regions.iter().flat_map(|reg| place::ladder_stage_ids(reg, d)).collect();
            (d.clone(), ids.iter().copied().filter(|id| ladder.contains(id)).collect())
        })
        .collect()
}

/// What opening a stage came to.
pub enum Opened {
    /// Its champion picker is coming.
    Ready,
    /// The map would not show the difficulty.
    Difficulty,
    /// No tile holds the stage.
    NoStage,
    /// The map did not come up.
    NoScreen,
}

/// WRITE (a screen) — opens the champion picker of stage `id` (`region`,
/// position `n`, `difficulty`): the map, its difficulty, the stage's tile.
pub async fn open_stage(
    link: &GameLink,
    region: &str,
    difficulty: &str,
    n: usize,
    id: i64,
) -> LinkResult<Opened> {
    let c = city();
    let m = &c.map;
    if !open_screen(link, &m.screen, &m.hud).await? {
        return Ok(Opened::NoScreen);
    }
    if !set_difficulty(link, difficulty).await? {
        return Ok(Opened::Difficulty);
    }
    if region == c.main_boss_region {
        link.ui_invoke_at(&m.root, &m.main_boss, &m.tile_open).await?;
        return Ok(Opened::Ready);
    }
    let Some(tile) = tile_of(link, region, n, id).await else { return Ok(Opened::NoStage) };
    link.ui_invoke(&tile, Some(&m.tile_open), None).await?;
    Ok(Opened::Ready)
}
