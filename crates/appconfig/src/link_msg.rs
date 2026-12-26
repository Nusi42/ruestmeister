//! A game-connection error as a message the UI translates.
//!
//! Every command that talks to the game can fail inside the bridge, and that
//! failure used to reach the screen as `LinkError`'s English Display ("game
//! bridge rejected …"). Here it becomes a [`UiMsg`]: a refusal that already
//! IS one (an autopilot step's own `rejected(UiMsg::new(…))`) passes through
//! whole, and anything else rides inside a translated sentence as `{error}` —
//! the bridge's own text is evidence, not prose (docs/ssot.md, SSOT #3).
//!
//! `LinkError`'s Display stays for the logs and the diagnostic reports.

use crate::app_messages::{self, UiMsg};
use gamelink::LinkError;

/// What the user reads for a game-connection error.
pub fn link_msg(e: &LinkError) -> UiMsg {
    match e {
        LinkError::Rejected { message, .. } | LinkError::VaultFull { message, .. } => {
            let carried = gamelink::carries_message(message)
                .then(|| serde_json::from_str::<UiMsg>(message).ok())
                .flatten()
                .filter(|m| !m.key.is_empty());
            carried.unwrap_or_else(|| UiMsg::new(app_messages::GAME_REFUSED).with("error", message))
        }
        LinkError::Unreachable(_) => UiMsg::new(app_messages::BRIDGE_UNREACHABLE),
        LinkError::BattleOnScreen { .. } => UiMsg::new(app_messages::BATTLE_ON_SCREEN),
        LinkError::Payload { endpoint, source } => {
            UiMsg::new(app_messages::GAME_ODD_ANSWER).with("error", format!("{endpoint}: {source}"))
        }
    }
}

/// [`link_msg`] as a command rejection — `.map_err(link_rejection)`.
pub fn link_rejection(e: LinkError) -> String {
    link_msg(&e).into_rejection()
}

/// A message that names no values, as a command rejection — the one
/// spelling of `UiMsg::new(key).into_rejection()`.
pub fn err_msg(key: &str) -> String {
    UiMsg::new(key).into_rejection()
}

/// Something went wrong inside the app itself — a state the user cannot
/// cause and cannot fix. `error` is the machine reason, as evidence.
pub fn internal(error: impl std::fmt::Display) -> String {
    UiMsg::new(app_messages::APP_INTERNAL).with("error", error).into_rejection()
}

/// A save that failed on disk: `error` is the OS reason, as evidence.
pub fn cannot_save(error: impl std::fmt::Display) -> String {
    UiMsg::new(app_messages::PROFILE_CANNOT_WRITE).with("error", error).into_rejection()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rejected(message: &str) -> LinkError {
        LinkError::Rejected { endpoint: "arena".into(), message: message.into() }
    }

    #[test]
    fn a_message_passes_through_and_text_rides_as_evidence() {
        let own = UiMsg::new(app_messages::ARENA_TOKENS_LEFT);
        let carried = own.clone().into_rejection();
        assert_eq!(link_msg(&rejected(&carried)), own);
        // A path that only stringifies the error still hands the UI the message.
        assert_eq!(rejected(&carried).to_string(), carried);
        let raw = link_msg(&rejected("no such method"));
        assert_eq!(raw.key, app_messages::GAME_REFUSED);
        assert_eq!(raw.params.get("error").map(String::as_str), Some("no such method"));
        // A bridge text that happens to be json but no message stays evidence.
        assert_eq!(link_msg(&rejected("{\"ok\":false}")).key, app_messages::GAME_REFUSED);
    }

    #[test]
    fn a_screen_change_over_a_battle_says_so() {
        let e = LinkError::BattleOnScreen { endpoint: "navigate".into() };
        assert_eq!(link_msg(&e).key, app_messages::BATTLE_ON_SCREEN);
    }
}
