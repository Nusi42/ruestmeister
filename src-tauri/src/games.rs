//! The games that run right now, and which of them a start or an attach is
//! about (docs/several-games.md).

use std::collections::{HashMap, HashSet};
use std::ops::Deref;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use gamelink::{ports, GameLink, Memory};
use serde::Serialize;
use tauri::ipc::{CommandArg, CommandItem, InvokeError};
use tauri::{Emitter, Manager, Runtime};

/// How often the ports are asked for games that came up on their own.
const SCAN_EVERY: std::time::Duration = std::time::Duration::from_secs(15);

/// What is known about one game ([`GameLink::memory`]).
#[derive(Default)]
struct Known {
    /// The account last seen logged into it. Kept when the game closes, so
    /// its account never falls to another game.
    account: Mutex<Option<String>>,
    /// That account's name, as the game last said it.
    name: Mutex<Option<String>>,
    /// Its bridge answered the recorder's last poll.
    answering: AtomicBool,
    /// A start or an attach is bringing its bridge up on the port it has.
    starting: AtomicBool,
}

/// The account last seen in `link`'s game.
pub fn account_of(link: &GameLink) -> Option<String> {
    link.memory::<Known>().account.lock().unwrap().clone()
}

/// The account to file something under that happened in `link`'s game: its
/// own, else the last synced one.
pub fn account_or_recent(link: &GameLink, store: &crate::store::Store) -> Option<String> {
    account_of(link).or_else(|| store.most_recent_account())
}

/// Holds the port of a game being started, until dropped.
pub struct Starting(Arc<Known>);

impl Starting {
    pub fn new(link: &GameLink) -> Self {
        let known = link.memory::<Known>();
        known.starting.store(true, Ordering::Relaxed);
        Self(known)
    }
}

impl Drop for Starting {
    fn drop(&mut self) {
        self.0.starting.store(false, Ordering::Relaxed);
    }
}

/// Every game the app knows, one link each, and which one each window shows.
/// A game stays listed after it closes: its account's calls then find it
/// closed, and never another account's game.
pub struct Games {
    /// Never empty: before any game is known, the first is the configured
    /// port's.
    links: RwLock<Vec<GameLink>>,
    /// By window label. A window that is not listed shows the first game.
    windows: Mutex<HashMap<String, GameLink>>,
    /// The windows with a run, a drive or a search on.
    busy: Mutex<HashSet<String>>,
    /// What is kept per window ([`OfWindow`]), by its label.
    kept: Mutex<HashMap<String, Memory>>,
}

impl Games {
    pub fn new(first: GameLink) -> Self {
        Self {
            windows: Mutex::new(HashMap::from([(crate::MAIN_WINDOW.to_owned(), first.clone())])),
            links: RwLock::new(vec![first]),
            busy: Mutex::default(),
            kept: Mutex::default(),
        }
    }

    pub fn links(&self) -> Vec<GameLink> {
        self.links.read().unwrap().clone()
    }

    pub fn of_window(&self, label: &str) -> GameLink {
        let shown = self.windows.lock().unwrap().get(label).cloned();
        shown.unwrap_or_else(|| self.links.read().unwrap()[0].clone())
    }

    /// Makes the window `label` show `link`'s game.
    pub fn show(&self, label: &str, link: &GameLink) {
        self.windows.lock().unwrap().insert(label.to_owned(), link.clone());
    }

    /// The window `label` is gone.
    pub fn forget_window(&self, label: &str) {
        self.windows.lock().unwrap().remove(label);
        self.set_busy(label, false);
        self.kept.lock().unwrap().remove(label);
    }

    pub fn set_busy(&self, label: &str, on: bool) {
        let mut busy = self.busy.lock().unwrap();
        if on {
            busy.insert(label.to_owned());
        } else {
            busy.remove(label);
        }
    }

    pub fn busy(&self, label: &str) -> bool {
        self.busy.lock().unwrap().contains(label)
    }

    fn kept<T: Default + Send + Sync + 'static>(&self, label: &str) -> Arc<T> {
        self.kept.lock().unwrap().entry(label.to_owned()).or_default().get()
    }

    /// The games that answer with an account logged in: link, account, name.
    pub fn open(&self) -> Vec<(GameLink, String, Option<String>)> {
        let links = self.links().into_iter();
        links
            .filter_map(|link| {
                let known = link.memory::<Known>();
                let account = known.account.lock().unwrap().clone()?;
                let name = known.name.lock().unwrap().clone();
                known.answering.load(Ordering::Relaxed).then_some((link, account, name))
            })
            .collect()
    }

    /// Notes whether `link`'s bridge answered. False when no game answers.
    pub fn answered(&self, link: &GameLink, yes: bool) -> bool {
        link.memory::<Known>().answering.store(yes, Ordering::Relaxed);
        self.links().iter().any(|l| l.memory::<Known>().answering.load(Ordering::Relaxed))
    }

    pub fn at_port(&self, port: u16) -> Option<GameLink> {
        self.links().into_iter().find(|l| l.port() == Some(port))
    }

    /// The ports of every game but `link`'s.
    pub fn ports_but(&self, link: Option<&GameLink>) -> Vec<u16> {
        let mut links = self.links();
        links.retain(|l| !link.is_some_and(|own| own.same_game(l)));
        links.iter().filter_map(GameLink::port).collect()
    }

    /// The link a new game for `account` gets: the one its last game had, else
    /// the window's own where that game is closed and no other window shows
    /// it. `None`: it needs a new one.
    pub fn link_to_start(
        &self,
        label: &str,
        account: Option<&str>,
        open: &[OpenGame],
    ) -> Option<GameLink> {
        let own = account
            .and_then(|a| self.links().into_iter().find(|l| account_of(l).as_deref() == Some(a)));
        own.or_else(|| {
            let shown = self.of_window(label);
            let closed = !open.iter().any(|g| g.port.is_some() && g.port == shown.port());
            let elsewhere =
                self.windows.lock().unwrap().iter().any(|(w, l)| w != label && l.same_game(&shown));
            (closed && !elsewhere).then_some(shown)
        })
    }

    /// Matches the bridges that answer (port, account) to the known games.
    /// Returns the ports of games not known yet.
    fn match_up(&self, found: &[(u16, Option<String>)]) -> Vec<u16> {
        let links = self.links();
        let known: Vec<_> = links.iter().map(|l| l.memory::<Known>()).collect();
        let mut used = vec![false; links.len()];
        let mut left: Vec<_> = found.iter().map(|(port, account)| (*port, account)).collect();
        // An account keeps its link, whatever port its game came back on. The
        // links still right go first: one account can be in two games.
        for same_port in [true, false] {
            left.retain(|(port, account)| {
                let Some(account) = account else { return true };
                let link = (0..links.len()).find(|&i| {
                    !used[i]
                        && (!same_port || links[i].port() == Some(*port))
                        && known[i].account.lock().unwrap().as_ref() == Some(account)
                });
                let Some(i) = link else { return true };
                used[i] = true;
                if !known[i].starting.load(Ordering::Relaxed) {
                    links[i].set_port(*port);
                }
                false
            });
        }
        // Then the port: the same game, now logged into another account.
        left.retain(|(port, account)| {
            let Some(i) = (0..links.len()).find(|&i| !used[i] && links[i].port() == Some(*port))
            else {
                return true;
            };
            used[i] = true;
            if account.is_some() {
                known[i].account.lock().unwrap().clone_from(account);
            }
            false
        });
        // Then a link that never had a game.
        left.retain(|(port, account)| {
            let free = (0..links.len()).find(|&i| {
                !used[i]
                    && known[i].account.lock().unwrap().is_none()
                    && !known[i].starting.load(Ordering::Relaxed)
            });
            let Some(i) = free else { return true };
            used[i] = true;
            links[i].set_port(*port);
            known[i].account.lock().unwrap().clone_from(account);
            false
        });
        left.into_iter().map(|(port, _)| port).collect()
    }
}

/// Lists a new game on `port` and starts what runs beside every game.
pub fn add(app: &tauri::AppHandle, port: u16) -> GameLink {
    let link = GameLink::localhost(port);
    app.state::<Games>().links.write().unwrap().push(link.clone());
    crate::watch_game(app, &link);
    link
}

/// Looks for games and takes in the new ones; answers every running game.
/// One look at a time: two would each take in the same new game.
pub async fn look(app: &tauri::AppHandle, shown: &GameLink, preferred: u16) -> Vec<OpenGame> {
    static LOOKING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _one = LOOKING.lock().await;
    let found = open_games(preferred).await;
    let bridged: Vec<_> =
        found.iter().filter_map(|g| Some((g.port?, g.account_id.clone()))).collect();
    let games = app.state::<Games>();
    for port in games.match_up(&bridged) {
        let link = add(app, port);
        let account = bridged.iter().find(|(p, _)| *p == port).and_then(|(_, a)| a.clone());
        *link.memory::<Known>().account.lock().unwrap() = account;
    }
    for g in &found {
        if let (Some(link), Some(name)) = (g.port.and_then(|p| games.at_port(p)), &g.name) {
            *link.memory::<Known>().name.lock().unwrap() = Some(name.clone());
        }
    }
    let mine = shown.port();
    found
        .into_iter()
        .map(|g| OpenGame { connected: g.port.is_some() && g.port == mine, ..g })
        .collect()
}

/// Takes in games that came up without the app's doing.
pub async fn look_loop(app: tauri::AppHandle) {
    loop {
        let preferred = app.state::<crate::ConfigState>().config.lock().unwrap().ports.bridge;
        let shown = app.state::<Games>().of_window(crate::MAIN_WINDOW);
        look(&app, &shown, preferred).await;
        tokio::time::sleep(SCAN_EVERY).await;
    }
}

/// Emits to the windows that show `link`'s game, and to no other. The page
/// hears it with `listenHere` (src/api.ts).
pub fn tell(app: &tauri::AppHandle, link: &GameLink, event: &str, payload: impl Serialize + Clone) {
    let Some(games) = app.try_state::<Games>() else { return };
    for label in app.webview_windows().keys() {
        if games.of_window(label).same_game(link) {
            let _ = app.emit_to(label.as_str(), event, payload.clone());
        }
    }
}

fn of_caller<R: Runtime>(command: &CommandItem<'_, R>) -> GameLink {
    let webview = command.message.webview_ref();
    webview.state::<Games>().of_window(webview.label())
}

/// A command's argument: the link to the game its window shows. Commands take
/// this, so no page has to say which game it means.
#[derive(Clone)]
pub struct Link(GameLink);

impl Link {
    pub fn inner(&self) -> &GameLink {
        &self.0
    }
}

impl Deref for Link {
    type Target = GameLink;
    fn deref(&self) -> &GameLink {
        &self.0
    }
}

impl<'de, R: Runtime> CommandArg<'de, R> for Link {
    fn from_command(command: CommandItem<'de, R>) -> Result<Self, InvokeError> {
        Ok(Self(of_caller(&command)))
    }
}

/// A command's argument: the `T` kept for the game its window shows
/// ([`GameLink::memory`]).
pub struct OfGame<T> {
    kept: Arc<T>,
}

impl<T> Deref for OfGame<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.kept
    }
}

impl<'de, R: Runtime, T: Default + Send + Sync + 'static> CommandArg<'de, R> for OfGame<T> {
    fn from_command(command: CommandItem<'de, R>) -> Result<Self, InvokeError> {
        Ok(Self { kept: of_caller(&command).memory() })
    }
}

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
    /// Whether this is the game the asking window shows.
    pub connected: bool,
}

/// Every running game: those with a bridge by port, then those without.
/// `preferred` is where the port scan starts (the configured port).
async fn open_games(preferred: u16) -> Vec<OpenGame> {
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
            connected: false,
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

/// A command's argument: the `T` kept for the window that calls. For work a
/// page started and answers for itself (a search), whatever game it shows.
pub struct OfWindow<T> {
    kept: Arc<T>,
}

impl<T> Deref for OfWindow<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.kept
    }
}

impl<'de, R: Runtime, T: Default + Send + Sync + 'static> CommandArg<'de, R> for OfWindow<T> {
    fn from_command(command: CommandItem<'de, R>) -> Result<Self, InvokeError> {
        let webview = command.message.webview_ref();
        Ok(Self { kept: webview.state::<Games>().kept(webview.label()) })
    }
}

impl OpenGame {
    /// Whether this may be `account`'s game: nothing says it is another's.
    fn may_be(&self, account: Option<&str>) -> bool {
        match (account, self.account_id.as_deref()) {
            (Some(wanted), Some(there)) => wanted == there,
            _ => true,
        }
    }
}

/// Whether a START for `account` may replace the plugin file, which closes
/// every open game: not while another account's is among them.
pub fn may_close_for(games: &[OpenGame], account: Option<&str>) -> bool {
    games.len() <= 1 && games.iter().all(|g| g.may_be(account))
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
    let mut bridged = games.iter().filter(|g| g.port.is_some());
    match bridged.clone().find(|g| g.may_be(account)).and_then(|g| g.port) {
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
    fn a_start_closes_no_other_accounts_game() {
        assert!(may_close_for(&[], Some("a")));
        assert!(may_close_for(&[game(Some(1), Some("a"))], Some("a")));
        assert!(may_close_for(&[game(None, None)], Some("a")), "its own, stuck");
        assert!(!may_close_for(&[game(Some(1), Some("b"))], Some("a")));
        assert!(!may_close_for(&[game(Some(1), Some("a")), game(None, None)], Some("a")));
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

    fn found(list: &[(u16, &str)]) -> Vec<(u16, Option<String>)> {
        list.iter().map(|(p, a)| (*p, (!a.is_empty()).then(|| (*a).to_owned()))).collect()
    }

    /// Games on `ports`, taken in the way [`look`] does.
    fn games(list: &[(u16, &str)]) -> Games {
        let games = Games::new(GameLink::localhost(1));
        for port in games.match_up(&found(list)) {
            let link = GameLink::localhost(port);
            let account = list.iter().find(|(p, _)| *p == port).map(|(_, a)| (*a).to_owned());
            *link.memory::<Known>().account.lock().unwrap() = account;
            games.links.write().unwrap().push(link);
        }
        games
    }

    fn port_of(games: &Games, account: &str) -> Option<u16> {
        games.links().iter().find(|l| account_of(l).as_deref() == Some(account))?.port()
    }

    #[test]
    fn an_account_keeps_its_game_when_the_ports_swap() {
        let games = games(&[(1, "a"), (2, "b")]);
        let a = games.of_window("main");
        assert!(games.match_up(&found(&[(1, "b"), (2, "a")])).is_empty());
        assert_eq!((port_of(&games, "a"), port_of(&games, "b")), (Some(2), Some(1)));
        assert_eq!(a.port(), Some(2), "a link already handed out follows its account");
    }

    #[test]
    fn a_closed_game_does_not_hand_its_account_to_the_other() {
        let games = games(&[(1, "a"), (2, "b")]);
        assert!(games.match_up(&found(&[(2, "b")])).is_empty());
        assert_eq!(port_of(&games, "a"), Some(1));
        assert_eq!(games.match_up(&found(&[(2, "b"), (3, "c")])), [3], "a third is its own");
        assert!(games.match_up(&found(&[(2, "b"), (4, "a")])).is_empty());
        assert_eq!(port_of(&games, "a"), Some(4), "back on another port");
    }

    #[test]
    fn one_account_in_two_games_is_two_links() {
        let games = games(&[(1, "a"), (2, "b")]);
        assert!(games.match_up(&found(&[(1, "b"), (2, "b")])).is_empty());
        let mut ports: Vec<_> = games.links().iter().filter_map(GameLink::port).collect();
        ports.sort_unstable();
        assert_eq!(ports, [1, 2], "no two links on one port");
    }

    #[test]
    fn a_login_switched_in_one_game_stays_that_game() {
        let games = games(&[(1, "a")]);
        assert!(games.match_up(&found(&[(1, "")])).is_empty());
        assert_eq!(port_of(&games, "a"), Some(1), "logging in is no other account");
        assert!(games.match_up(&found(&[(1, "b")])).is_empty());
        assert_eq!((games.links().len(), port_of(&games, "b")), (1, Some(1)));
    }

    #[test]
    fn the_first_link_goes_to_wherever_the_game_is() {
        let games = games(&[(5, "a")]);
        assert_eq!((games.links().len(), port_of(&games, "a")), (1, Some(5)));
    }

    #[test]
    fn a_game_being_started_keeps_its_port() {
        let games = Games::new(GameLink::localhost(1));
        let link = games.of_window("main");
        let starting = Starting::new(&link);
        assert_eq!(games.match_up(&found(&[(2, "b")])), [2]);
        assert_eq!(link.port(), Some(1));
        drop(starting);
        assert!(games.match_up(&found(&[(2, "b")])).is_empty());
    }

    #[test]
    fn a_start_never_takes_a_running_games_link() {
        let games = games(&[(1, "a"), (2, "b")]);
        let port = |account, answering: &[u16]| {
            let open: Vec<_> = answering.iter().map(|p| game(Some(*p), None)).collect();
            games.link_to_start("main", account, &open).and_then(|l| l.port())
        };
        assert_eq!(port(Some("b"), &[1]), Some(2), "its last game's");
        assert_eq!(port(Some("c"), &[1, 2]), None, "the window's game runs");
        assert_eq!(port(Some("c"), &[2]), Some(1), "the window's game is closed");
        games.show("other", &games.of_window("main"));
        assert_eq!(port(Some("c"), &[2]), None, "another window shows it");
    }

    #[test]
    fn each_window_reaches_its_own_game_and_memory() {
        let games = games(&[(1, "a"), (2, "b")]);
        games.show("other", &games.at_port(2).unwrap());
        let (main, other) = (games.of_window("main"), games.of_window("other"));
        assert_eq!((main.port(), other.port()), (Some(1), Some(2)));
        main.memory::<AtomicBool>().store(true, Ordering::Relaxed);
        assert!(main.clone().memory::<AtomicBool>().load(Ordering::Relaxed));
        assert!(!other.memory::<AtomicBool>().load(Ordering::Relaxed));
        assert_eq!(games.ports_but(Some(&main)), [2]);
        assert_eq!(games.ports_but(None), [1, 2], "a new game takes none of them");
    }

    #[test]
    fn a_closed_game_is_not_every_game_gone() {
        let games = games(&[(1, "a"), (2, "b")]);
        let (a, b) = (games.at_port(1).unwrap(), games.at_port(2).unwrap());
        assert!(games.answered(&a, true));
        assert!(games.answered(&b, false));
        assert!(!games.answered(&a, false));
    }

    /// Against the games open right now, read only. Prints no account:
    /// `cargo test -p ruestmeister --lib games::tests::live -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "needs a running game"]
    async fn live() {
        let games = open_games(appconfig::DEFAULT_BRIDGE_PORT).await;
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
