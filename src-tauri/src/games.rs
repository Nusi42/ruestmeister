//! The games that run right now, and which of them a start or an attach is
//! about (docs/several-games.md).

use gamelink::{ports, GameLink};
use serde::Serialize;

/// One running game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpenGame {
    /// Its process. `None` from a bridge too old to say.
    pub pid: Option<u32>,
    /// The port its bridge answers on. `None` while it carries none.
    pub port: Option<u16>,
    /// The account logged into it, `None` without a bridge or a login.
    pub account_id: Option<String>,
    pub name: Option<String>,
    /// Whether this is the game the app is connected to.
    pub connected: bool,
}

/// Every running game: those with a bridge by port, then those without.
/// `preferred` is where the port scan starts (the configured port).
pub async fn open_games(link: &GameLink, preferred: u16) -> Vec<OpenGame> {
    let mut games = Vec::new();
    for port in ports::discover_all(preferred).await {
        let game = GameLink::localhost(port);
        let pid = game.status().await.ok().and_then(|s| s.pid);
        let who = game.live_identity().await;
        games.push(OpenGame {
            pid,
            port: Some(port),
            account_id: who.social_id,
            name: who.name,
            connected: game.base_url() == link.base_url(),
        });
    }
    let named: Vec<u32> = games.iter().filter_map(|g| g.pid).collect();
    // An old bridge that names no process would be listed twice; then the
    // processes are left out rather than counted double.
    if named.len() == games.len() {
        let rest = autopilot::launcher::running_games().into_iter().filter(|p| !named.contains(p));
        games.extend(rest.map(|pid| OpenGame {
            pid: Some(pid),
            port: None,
            account_id: None,
            name: None,
            connected: false,
        }));
    }
    games
}

/// What to connect to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Door {
    /// A bridge that answers on this port already.
    Bridge(u16),
    /// A new bridge on a free port: into a game without one, or a new game.
    New,
    /// Only another account's game is open, and the launcher would start the
    /// account it was last used with: the user has to choose.
    Choose,
}

/// Where a START for `account` goes. Without an account any bridge will do, as
/// will one whose game is still logging in: that is a start pressed twice.
pub fn door_to_start(games: &[OpenGame], account: Option<&str>, can_attach: bool) -> Door {
    let fits = |g: &&OpenGame| match (account, g.account_id.as_deref()) {
        (Some(wanted), Some(there)) => wanted == there,
        _ => true,
    };
    let mut bridged = games.iter().filter(|g| g.port.is_some());
    match bridged.clone().find(fits).and_then(|g| g.port) {
        Some(port) => Door::Bridge(port),
        // A game with a silent bridge counts for nothing here: it may be this
        // account's own, stuck, and the launcher module restarts it.
        None if can_attach || bridged.next().is_none() => Door::New,
        None => Door::Choose,
    }
}

/// Where an ATTACH goes: the account's own game, else a game nobody is
/// connected to yet, else any bridge.
pub fn door_to_attach(games: &[OpenGame], account: Option<&str>, can_attach: bool) -> Door {
    let bridged = || games.iter().filter(|g| g.port.is_some());
    let own = account
        .and_then(|wanted| bridged().find(|g| g.account_id.as_deref() == Some(wanted)))
        .and_then(|g| g.port);
    match own {
        Some(port) => Door::Bridge(port),
        None if can_attach => Door::New,
        None => bridged().find_map(|g| g.port).map_or(Door::New, Door::Bridge),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(port: Option<u16>, account: Option<&str>) -> OpenGame {
        OpenGame {
            pid: Some(1),
            port,
            account_id: account.map(str::to_owned),
            name: None,
            connected: false,
        }
    }

    #[test]
    fn a_start_never_lands_on_another_account() {
        let other = [game(Some(1), Some("b"))];
        assert_eq!(door_to_start(&other, Some("a"), false), Door::Choose);
        // A game without a bridge may be the wanted one.
        assert_eq!(door_to_start(&other, Some("a"), true), Door::New);
        let both = [game(Some(1), Some("b")), game(Some(2), Some("a"))];
        assert_eq!(door_to_start(&both, Some("a"), true), Door::Bridge(2));
    }

    #[test]
    fn a_start_for_any_account_takes_the_first_bridge() {
        assert_eq!(door_to_start(&[game(Some(1), Some("b"))], None, false), Door::Bridge(1));
        assert_eq!(door_to_start(&[], None, false), Door::New);
        assert_eq!(door_to_start(&[], Some("a"), false), Door::New);
    }

    #[test]
    fn a_game_still_logging_in_is_not_started_twice() {
        assert_eq!(door_to_start(&[game(Some(1), None)], Some("a"), false), Door::Bridge(1));
    }

    #[test]
    fn a_stuck_game_is_started_again() {
        assert_eq!(door_to_start(&[game(None, None)], Some("a"), false), Door::New);
        let beside = [game(Some(1), Some("b")), game(None, None)];
        assert_eq!(door_to_start(&beside, Some("a"), false), Door::Choose);
    }

    /// Against the games open right now, read only. Prints no account:
    /// `cargo test -p ruestmeister --lib games::tests::live -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "needs a running game"]
    async fn live() {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        let games = open_games(&link, appconfig::DEFAULT_BRIDGE_PORT).await;
        for g in &games {
            println!(
                "pid {:?} port {:?} account known {} connected {}",
                g.pid,
                g.port,
                g.account_id.is_some(),
                g.connected
            );
        }
        let mut ids: Vec<_> = games.iter().filter_map(|g| g.account_id.clone()).collect();
        let (all, _) = (ids.len(), ids.sort());
        ids.dedup();
        assert_eq!(ids.len(), all, "two games, one account");
        for g in games.iter().filter(|g| g.account_id.is_some()) {
            let door = door_to_start(&games, g.account_id.as_deref(), false);
            assert_eq!(door, Door::Bridge(g.port.unwrap()));
        }
        println!("a stranger's start: {:?}", door_to_start(&games, Some("nobody"), false));
    }

    #[test]
    fn an_attach_reaches_the_second_game() {
        let games = [game(Some(1), Some("b")), game(None, None)];
        assert_eq!(door_to_attach(&games, None, true), Door::New);
        assert_eq!(door_to_attach(&games, Some("b"), true), Door::Bridge(1));
        assert_eq!(door_to_attach(&games[..1], Some("a"), false), Door::Bridge(1));
        assert_eq!(door_to_attach(&[], None, false), Door::New);
    }
}
