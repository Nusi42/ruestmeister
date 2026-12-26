//! Task engine for automated play: brings the game up and runs tasks
//! against the in-game bridge.

/// One `verify:` line at Info where a game path that has not run live runs
/// (docs/BACKLOG.md: `grep "verify:"` the app's log). The prefix is spelled
/// here only, so the grep and every line agree.
macro_rules! verify {
    ($($arg:tt)*) => { log::info!("verify: {}", format_args!($($arg)*)) };
}

pub mod arena;
pub mod background;
pub mod battle;
pub mod battle_drive;
pub mod battle_events;
pub mod battle_shadow;
pub mod board_value;
pub mod bridge_stamp;
pub mod checkroom;
pub mod cursed_city;
pub mod daily;
/// Value-field readers for walker dumps — shared with the app, so the
/// one-byte-bool rule is never re-derived there.
pub mod dump;
pub mod dungeon;
pub mod energy;
pub mod grim_forest;
pub mod heroes_selection;
pub mod iron_twins;
pub mod key_state;
pub mod launcher;
pub mod live_arena;
pub mod message_box;
pub mod sell_stage;
pub mod setup;
pub mod truth;
pub mod upgrade;

/// A step's refusal on `endpoint`: the message the user reads, carried whole
/// inside `LinkError::Rejected` (`appconfig::link_msg` hands it back out).
/// Each module wraps this as its own `rejected(m)`, naming its surface once.
pub(crate) fn refused(endpoint: &str, m: appconfig::UiMsg) -> gamelink::LinkError {
    gamelink::LinkError::Rejected { endpoint: endpoint.into(), message: m.into_rejection() }
}
