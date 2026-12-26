//! Iron Twins Fortress WRITES. Its state is read with every key leg's
//! (`key_state`); what changes the account lives here.

use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{GameLink, LinkError};

/// The endpoint every refusal here names.
const ENDPOINT: &str = "ironTwins";

/// WRITE (spends gems) — the day's Fortress Key refill, bought for at most
/// `max_gems` on `region`'s dungeon screen (SSOT `keyLegs._ironTwinsComment`).
/// Refused while a key is left, and when it costs more than `max_gems`.
pub async fn refill(
    link: &GameLink,
    region: &str,
    max_gems: i64,
) -> gamelink::LinkResult<crate::arena::RefillOutcome> {
    let s = surface();
    let it = &s.key_legs.iron_twins;
    // The app only passes the SSOT's own keeps: another key is a bug, not a
    // screen that failed to open.
    let door = it.doors.get(region).ok_or_else(|| LinkError::Rejected {
        endpoint: ENDPOINT.into(),
        message: format!("not an Iron Twins keep: {region}"),
    })?;
    let list = &s.dungeon.dialogs.list;
    link.open_dungeon(door).await?;
    if !crate::dungeon::wait_for_dialog(link, list).await {
        return Err(crate::refused(
            ENDPOINT,
            UiMsg::new(app_messages::DUNGEON_DID_NOT_OPEN).with("region", region),
        ));
    }
    crate::arena::refill_at(link, list, &it.counters, &it.keys, it.key_resource, max_gems, None)
        .await
}
