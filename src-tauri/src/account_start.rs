//! Starts one account's game beside the games that run
//! (docs/several-games.md). Plarium Play starts the account it was last used
//! with, so it is switched first: by the app where it knows the account's
//! profile picture there, else by the user. That picture is learned while the
//! user does it.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use appconfig::{app_messages, err_msg};
use autopilot::launcher;
use gamelink::GameLink;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::app_events::ACCOUNT_START_EVENT;
use crate::games::{self, Games};
use crate::stored_file;

/// How long the user has to choose the account and press Play.
const PICK_TIMEOUT: Duration = Duration::from_secs(600);
/// How long a started game may take to log in.
const LOGIN_TIMEOUT: Duration = Duration::from_secs(150);
const LOOK_EVERY: Duration = Duration::from_millis(500);

const FILE_NAME: &str = "launcher-pictures.json";
const WHAT: &str = "the accounts' pictures in Plarium Play";
const VERSION: u32 = 1;

/// Which account has which profile picture in this PC's Plarium Play.
#[derive(Debug, Serialize, Deserialize)]
struct LauncherPictures {
    version: u32,
    /// Account id → picture.
    pictures: BTreeMap<String, Picture>,
}

impl LauncherPictures {
    fn path(app: &AppHandle) -> Option<PathBuf> {
        Some(crate::app_data_dir(app)?.join(FILE_NAME))
    }

    fn load(app: &AppHandle) -> Self {
        Self::path(app)
            .and_then(|p| stored_file::read(&p, WHAT))
            .and_then(|raw| stored_file::decode(raw, VERSION, WHAT))
            .unwrap_or_else(|| Self { version: VERSION, pictures: BTreeMap::new() })
    }

    fn save(&self, app: &AppHandle) {
        if let Some(path) = Self::path(app) {
            stored_file::save(&path, WHAT, self);
        }
    }

    /// Whether it was new.
    fn learn(&mut self, account: &str, picture: &Picture) -> bool {
        if self.pictures.get(account).is_some_and(|p| p.same(picture)) {
            return false;
        }
        self.pictures.insert(account.to_owned(), picture.clone());
        true
    }

    /// `account`'s picture, `None` when another account has the same: the
    /// user tells those two apart.
    fn of(&self, account: &str) -> Option<&Picture> {
        let own = self.pictures.get(account)?;
        let shared = self.pictures.iter().any(|(id, p)| id != account && p.same(own));
        (!shared).then_some(own)
    }
}

/// `account` was removed from the app.
pub fn forget(app: &AppHandle, account: &str) {
    let mut known = LauncherPictures::load(app);
    if known.pictures.remove(account).is_some() {
        known.save(app);
    }
}

/// What a start is doing.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum Step {
    /// Plarium Play is opened again and switched.
    Launcher,
    /// The user chooses the account there and presses Play.
    Pick,
    /// The game comes up.
    Game,
    /// It is connected and logs in.
    Login,
}

/// `ACCOUNT_START_EVENT`'s payload; null when the start is over.
#[derive(Debug, Clone, Serialize)]
struct Progress<'a> {
    account: Option<&'a str>,
    step: Step,
}

/// A game that was started.
#[derive(Debug, Serialize)]
pub struct Started {
    /// The account logged into it, which may be another than asked for.
    /// `None`: it did not log in in time.
    account_id: Option<String>,
    name: Option<String>,
}

/// One start at a time: there is one launcher.
static RUNNING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static CANCELLED: AtomicBool = AtomicBool::new(false);

/// Starts `account`'s game, or without one a game for whichever account the
/// user picks in Plarium Play. The games that run go on, and the calling
/// window keeps what it shows. Null when the user cancelled.
#[tauri::command]
pub async fn account_start(
    app: AppHandle,
    window: tauri::Webview,
    account: Option<String>,
) -> Result<Option<Started>, String> {
    let started = start(&app, window.label(), account.as_deref()).await?;
    Ok(started.map(|(_, who)| who))
}

/// Gives up a start that waits for the user.
#[tauri::command]
pub fn account_start_cancel() {
    CANCELLED.store(true, Ordering::Relaxed);
}

/// [`account_start`], with the link to the game.
pub async fn start(
    app: &AppHandle,
    window: &str,
    account: Option<&str>,
) -> Result<Option<(GameLink, Started)>, String> {
    let _one = RUNNING.try_lock().map_err(|_| err_msg(app_messages::START_RUNNING))?;
    CANCELLED.store(false, Ordering::Relaxed);
    let done = run(app, window, account).await;
    let _ = app.emit_to(window, ACCOUNT_START_EVENT, None::<Progress>);
    done
}

async fn run(
    app: &AppHandle,
    window: &str,
    account: Option<&str>,
) -> Result<Option<(GameLink, Started)>, String> {
    let tell = |step| {
        let _ = app.emit_to(window, ACCOUNT_START_EVENT, Some(Progress { account, step }));
    };
    let config = app.state::<crate::ConfigState>().config.lock().unwrap().clone();
    if config.effective_launch_mode() != appconfig::LaunchMode::Inject {
        return Err(err_msg(app_messages::ATTACH_NEEDS_NORMAL_START));
    }
    tell(Step::Launcher);
    // Never closes a game for a newer plugin: those that run are others'.
    crate::refresh_bundle(app, &config, true, launcher::running_games().is_empty()).await;
    let inject = crate::build_inject_config(app, &config)?;
    let shown = app.state::<Games>().of_window(window);
    let look = || games::look(app, &shown, inject.bridge_port);

    let open = look().await;
    if let Some(running) =
        account.and_then(|a| open.iter().find(|g| g.account_id.as_deref() == Some(a)))
    {
        if let Some(link) = running.port.and_then(|p| app.state::<Games>().at_port(p)) {
            return Ok(Some(settled(app, link, running.account_id.clone(), running.name.clone())));
        }
    }
    // Its game still runs but stopped answering: the new one takes its place.
    let own = account.and_then(|a| {
        let links = app.state::<Games>().links();
        links.into_iter().find(|l| games::account_of(l).as_deref() == Some(a))
    });
    if let Some(own) = own {
        if own.game_pid().is_some() && own.status().await.is_err() {
            launcher::stop_own_game(&own).await.map_err(|e| e.rejection())?;
        }
    }

    // A game that runs without a connection may be the wanted one.
    if launcher::can_attach() {
        let (link, cfg) = crate::link_for_start(app, window, account, &open, &inject)?;
        let _starting = games::Starting::new(&link);
        tell(Step::Game);
        launcher::attach_running_injected(&link, &cfg).await.map_err(|e| e.rejection())?;
        tell(Step::Login);
        let who = logged_in(&link).await;
        look().await;
        if account.is_none() || who.0.as_deref() == account {
            return Ok(Some(settled(app, link, who.0, who.1)));
        }
    }

    let before = launcher::running_games();
    tell(Step::Launcher);
    launcher::reopen_launcher(&inject.launcher_exe).await.map_err(|e| e.rejection())?;
    let wanted = account.and_then(|a| LauncherPictures::load(app).of(a).cloned());
    let switched = match wanted {
        Some(picture) => {
            blocking(move || Page::ready().is_some_and(|p| p.switch_to(&picture))).await?
        }
        None => false,
    };
    let picked = if switched {
        if CANCELLED.load(Ordering::Relaxed) {
            return Ok(None);
        }
        tell(Step::Game);
        launcher::start_shown_account(&inject.launcher_exe).map_err(|e| e.rejection())?;
        None
    } else {
        tell(Step::Pick);
        let running = before.clone();
        match blocking(move || wait_for_pick(&running)).await? {
            Picked::Account(picture) => picture,
            Picked::Cancelled => return Ok(None),
            Picked::Nothing => {
                return Err(launcher::LaunchError::WindowTimeout(PICK_TIMEOUT.as_secs()).rejection())
            }
        }
    };

    tell(Step::Game);
    let (link, cfg) = crate::link_for_start(app, window, account, &look().await, &inject)?;
    let _starting = games::Starting::new(&link);
    launcher::inject_new_game(&link, &cfg, before).await.map_err(|e| e.rejection())?;
    tell(Step::Login);
    let who = logged_in(&link).await;
    look().await;
    // Read only now: the start took minutes, and an account may have been
    // forgotten meanwhile.
    let mut known = LauncherPictures::load(app);
    let changed = match (&who.0, &picked, account) {
        (Some(id), Some(picture), _) => known.learn(id, picture),
        // The picture led to another account: the user picks next time.
        (Some(id), None, Some(wanted)) if switched && id != wanted => {
            known.pictures.remove(wanted).is_some()
        }
        _ => false,
    };
    if changed {
        known.save(app);
    }
    Ok(Some(settled(app, link, who.0, who.1)))
}

/// The game answers: the account list shows it at once.
fn settled(
    app: &AppHandle,
    link: GameLink,
    account_id: Option<String>,
    name: Option<String>,
) -> (GameLink, Started) {
    app.state::<Games>().answered(&link, true);
    (link, Started { account_id, name })
}

/// Who logged into `link`'s game: the account and its name.
async fn logged_in(link: &GameLink) -> (Option<String>, Option<String>) {
    let start = Instant::now();
    loop {
        let who = link.live_identity().await;
        if who.social_id.is_some() || start.elapsed() >= LOGIN_TIMEOUT {
            return (who.social_id, who.name);
        }
        tokio::time::sleep(LOOK_EVERY).await;
    }
}

enum Picked {
    /// A new game runs. The account Plarium Play showed last before it.
    Account(Option<Picture>),
    Cancelled,
    Nothing,
}

/// Waits for a game that is not in `before`.
fn wait_for_pick(before: &[u32]) -> Picked {
    let start = Instant::now();
    let mut picture = None;
    while start.elapsed() < PICK_TIMEOUT {
        if CANCELLED.load(Ordering::Relaxed) {
            return Picked::Cancelled;
        }
        if launcher::running_games().iter().any(|pid| !before.contains(pid)) {
            return Picked::Account(picture);
        }
        if let Some(now) = Page::find().and_then(|p| p.signed_in()) {
            picture = Some(now);
        }
        std::thread::sleep(LOOK_EVERY);
    }
    Picked::Nothing
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(appconfig::internal)
}

#[cfg(windows)]
use crate::launcher_page::{Page, Picture};
#[cfg(not(windows))]
use no_launcher::{Page, Picture};

/// Elsewhere there is no Plarium Play to look at.
#[cfg(not(windows))]
mod no_launcher {
    #[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
    pub struct Picture(Vec<u8>);

    impl Picture {
        pub fn same(&self, other: &Self) -> bool {
            self == other
        }
    }

    pub struct Page;

    impl Page {
        pub fn find() -> Option<Self> {
            None
        }
        pub fn ready() -> Option<Self> {
            None
        }
        pub fn signed_in(&self) -> Option<Picture> {
            None
        }
        pub fn switch_to(&self, _: &Picture) -> bool {
            false
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn picture(value: u8) -> Picture {
        serde_json::from_value(serde_json::json!([value, value, value])).unwrap()
    }

    fn none() -> LauncherPictures {
        LauncherPictures { version: VERSION, pictures: BTreeMap::new() }
    }

    #[test]
    fn a_picture_two_accounts_share_names_neither() {
        let mut known = none();
        assert!(known.learn("a", &picture(10)));
        assert!(!known.learn("a", &picture(12)), "the same picture, nothing to save");
        assert!(known.learn("b", &picture(200)));
        assert_eq!(known.of("a"), Some(&picture(10)));
        assert!(known.learn("b", &picture(11)), "a changed picture is learned again");
        assert_eq!((known.of("a"), known.of("b")), (None, None));
        assert_eq!(known.of("c"), None);
    }

    #[test]
    fn the_pictures_survive_a_round_trip() {
        let mut known = none();
        known.learn("a", &picture(10));
        let raw = serde_json::to_value(&known).unwrap();
        let back: LauncherPictures = stored_file::decode(raw, VERSION, WHAT).unwrap();
        assert_eq!(back.pictures, known.pictures);
    }
}
