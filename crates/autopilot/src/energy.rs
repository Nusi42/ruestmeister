//! Energy for the farm (docs/farm-spec.md, "Energy"): what the inbox holds,
//! claiming one item of it, and one flask bought with gems. Every game path
//! is SSOT `energy` and `inbox`.

use std::time::Duration;

use appconfig::{app_messages, err_msg, link_rejection, UiMsg};
use gamelink::surface::{surface, SpendSignal};
use gamelink::GameLink;
use serde::Serialize;

use crate::arena::{get_bool, get_string, int_of, ticks_to_unix_ms, wait_gone, wait_open};
use crate::daily::collect_and_wait;
use crate::dump::field_i32;

/// One inbox item that gives energy.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnergyItem {
    pub id: i64,
    /// What it gives: a pack's own amount, a flask's the account's cap.
    pub energy: f64,
    pub flask: bool,
    /// When it runs out (unix ms); None = the date did not read.
    pub till_ms: Option<i64>,
}

/// What one bought flask did.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnergyBought {
    pub energy: u32,
    pub gems: i64,
}

fn energy_name() -> &'static str {
    surface().spend_name(SpendSignal::Energy)
}

/// One item's reads as an energy item; None for one that gives none. An item
/// with a second kind of black-market item beside the flask is not one: it
/// would claim that too.
fn energy_item(
    id: i64,
    resource: Option<f64>,
    bmi: Option<(&str, i64, i64)>,
    ticks: Option<i64>,
    cap: f64,
) -> Option<EnergyItem> {
    let till_ms = ticks.map(ticks_to_unix_ms);
    if let Some(energy) = resource.filter(|e| *e > 0.0) {
        return Some(EnergyItem { id, energy, flask: false, till_ms });
    }
    let (kind, count, kinds) = bmi?;
    (kind == surface().energy.flask_item && count > 0 && kinds == 1 && cap > 0.0)
        .then_some(EnergyItem { id, energy: cap * count as f64, flask: true, till_ms })
}

/// READ — every inbox item that gives energy.
pub async fn stock(link: &GameLink) -> Result<Vec<EnergyItem>, String> {
    let cap = cap(link).await?;
    let rows = crate::daily::inbox_rows(link, energy_name()).await.map_err(link_rejection)?;
    Ok(rows
        .iter()
        .filter_map(|r| {
            let bmi = r.item.as_ref().map(|(k, n, kinds)| (k.as_str(), *n, *kinds));
            energy_item(r.id, r.resource, bmi, r.ticks, cap)
        })
        .collect())
}

/// The account's energy cap: what one flask gives.
async fn cap(link: &GameLink) -> Result<f64, String> {
    let s = surface();
    let unread = || err_msg(app_messages::ENERGY_CAP_UNREAD);
    let level_path = &s.paths.account_level;
    let level = link
        .probe_many(level_path)
        .await
        .map_err(link_rejection)?
        .get(level_path)
        .and_then(|p| p.value.as_ref()?.as_i64())
        .filter(|l| *l > 0)
        .ok_or_else(unread)?;
    // The whole list: one number of it does not read through a path.
    link.appmodel_inspect(&s.energy.limits_path)
        .await
        .map_err(link_rejection)?
        .get("items")
        .and_then(|v| v.get(level as usize - 1)?.as_f64())
        .filter(|c| *c > 0.0)
        .ok_or_else(unread)
}

/// WRITE — claims the one inbox item `id` if it still gives energy, and waits
/// until the account shows it; answers how much came.
pub async fn claim(link: &GameLink, id: i64) -> Result<u32, String> {
    if !stock(link).await?.iter().any(|x| x.id == id) {
        return Err(err_msg(app_messages::ENERGY_ITEM_GONE));
    }
    collect_and_wait(link, id, energy_name()).await
}

/// WRITE — buys ONE flask with gems, at most `max_gems`. The game's own
/// window does it, opened from the energy counter of a screen that is up; the
/// Dungeons screen is opened when none has one.
pub async fn buy(link: &GameLink, max_gems: i64) -> Result<EnergyBought, String> {
    let s = surface();
    let e = &s.energy;
    let refill = &s.arena.refill;
    let held = || async { link.resources().await.ok().and_then(|m| m.get(energy_name()).copied()) };
    let before =
        held().await.ok_or_else(|| UiMsg::new(app_messages::ENERGY_UNREAD).into_rejection())?;
    let (dialog, counter) = match counter(link).await {
        Some(at) => at,
        None => {
            link.navigate(&e.counter_screen).await.map_err(link_rejection)?;
            let mut found = None;
            for _ in 0..20 {
                tokio::time::sleep(Duration::from_millis(500)).await;
                found = counter(link).await;
                if found.is_some() {
                    break;
                }
            }
            found.ok_or_else(|| err_msg(app_messages::ENERGY_WINDOW_CLOSED))?
        }
    };
    link.context_call(&dialog, Some(&counter), &refill.open_refill, None)
        .await
        .map_err(link_rejection)?;
    let overlay = &e.overlay;
    if !wait_open(link, overlay, Duration::from_secs(5)).await {
        return Err(err_msg(app_messages::ENERGY_WINDOW_CLOSED));
    }
    let done = buy_in_window(link, max_gems).await;
    let gems = match done {
        Ok(gems) => gems,
        Err(why) => {
            close(link).await;
            return Err(why);
        }
    };
    let mut after = None;
    for _ in 0..20 {
        tokio::time::sleep(Duration::from_millis(500)).await;
        // A whole unit: energy refills by itself in fractions.
        after = held().await.filter(|&a| a >= before + 1.0);
        if after.is_some() {
            break;
        }
    }
    close(link).await;
    let after = after.ok_or_else(|| err_msg(app_messages::ENERGY_BUY_NOTHING_CAME))?;
    Ok(EnergyBought { energy: (after - before).round() as u32, gems })
}

/// The gem side of the open window: the price checked, then one flask bought.
/// Nothing is pressed unless the window shows gems, one flask and a price in
/// the limit. Answers the gems.
async fn buy_in_window(link: &GameLink, max_gems: i64) -> Result<i64, String> {
    let e = &surface().energy;
    let o = &e.overlay;
    let unread = || err_msg(app_messages::ENERGY_PRICE_UNREAD);
    // The window opens on the inbox side while flasks are held.
    link.context_call(o, None, &e.show_offer, None).await.map_err(link_rejection)?;
    tokio::time::sleep(Duration::from_millis(500)).await;
    let side = int_of(crate::arena::getter(link, o, &e.side).await);
    let one = link
        .context_inspect_quiet(o, Some(&e.buttons))
        .await
        .ok()
        .and_then(|d| field_i32(&d, &e.buy_count));
    let in_gems = get_string(link, o, &e.price_icon).await.as_deref() == Some(&e.gem_icon);
    if side != Some(e.offer_side) || one != Some(1) || !in_gems {
        return Err(unread());
    }
    if get_bool(link, o, &e.can_purchase).await != Some(true) {
        return Err(err_msg(app_messages::ENERGY_NOT_SOLD));
    }
    let price = get_string(link, o, &e.price)
        .await
        .and_then(|s| gamelink::shown::count(&s))
        .and_then(|n| i64::try_from(n).ok())
        .filter(|p| *p > 0)
        .ok_or_else(unread)?;
    if price > max_gems {
        return Err(UiMsg::new(app_messages::ENERGY_TOO_DEAR)
            .with("max", max_gems)
            .with("price", price)
            .into_rejection());
    }
    link.context_call(o, Some(&e.buttons), &e.purchase, None).await.map_err(link_rejection)?;
    Ok(price)
}

/// Whether the game's energy refill window (`overlay`) is up — what a start
/// the account cannot pay for opens IN PLACE of a battle (read live:
/// over the dungeon picker, `/views` lists it in OverlayDialogs
/// beside the picker). A read. Nothing here closes it: its context's `Close`
/// set it closing that day but left it on screen, so a run that meets it ends
/// and says so (SSOT `energy._refillAskedComment`).
pub async fn refill_asked(link: &GameLink) -> bool {
    let overlay = &surface().energy.overlay;
    link.open_dialogs().await.is_ok_and(|v| v.iter().any(|n| n == overlay))
}

/// Closes the window if it is still up.
async fn close(link: &GameLink) {
    let e = &surface().energy;
    if link.context_inspect_quiet(&e.overlay, None).await.is_ok() {
        let _ = link.context_call(&e.overlay, None, &surface().arena.refill.close, None).await;
        wait_gone(link, &e.overlay).await;
    }
}

/// The energy counter of a screen that is up: its dialog and path.
async fn counter(link: &GameLink) -> Option<(String, String)> {
    let s = surface();
    for dialog in link.open_dialogs().await.ok()? {
        for i in 0..crate::arena::MAX_COUNTERS {
            let path = format!("{}/#{i}", s.arena.refill.counters);
            let Ok(d) = link.context_inspect_quiet(&dialog, Some(&path)).await else { break };
            if field_i32(&d, &s.arena.refill.resource_type) == Some(s.energy.resource_type_id) {
                return Some((dialog, path));
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_inbox_item_is_a_pack_a_flask_or_neither() {
        let flask = surface().energy.flask_item.as_str();
        let pack = energy_item(1, Some(1750.0), None, None, 130.0).unwrap();
        assert!(!pack.flask && pack.energy == 1750.0);
        let one = energy_item(2, None, Some((flask, 1, 1)), None, 130.0).unwrap();
        assert!(one.flask && one.energy == 130.0);
        let two = energy_item(3, Some(0.0), Some((flask, 2, 1)), None, 130.0).unwrap();
        assert_eq!(two.energy, 260.0);
        assert_eq!(energy_item(4, None, Some((flask, 1, 2)), None, 130.0), None, "a mixed prize");
        assert_eq!(energy_item(5, None, Some(("OtherItem", 1, 1)), None, 130.0), None);
        assert_eq!(energy_item(6, None, None, None, 130.0), None);
    }
}
