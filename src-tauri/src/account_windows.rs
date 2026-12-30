//! The windows that show an account: the main one, and one more for each
//! account opened in a window of its own (docs/several-games.md). Each holds
//! the whole app, shows one game ([`Games::show`]) and plays what was started
//! in it: a routine lives in its window's page and ends with it.

use appconfig::{app_messages, err_msg, ACCOUNT_PARAM, ACCOUNT_WINDOW, MAIN_WINDOW};
use gamelink::GameLink;
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::games::{Games, Link};

fn holds_app(label: &str) -> bool {
    label == MAIN_WINDOW || label.starts_with(ACCOUNT_WINDOW)
}

pub(crate) fn app_windows(app: &AppHandle) -> Vec<(String, WebviewWindow)> {
    app.webview_windows().into_iter().filter(|(label, _)| holds_app(label)).collect()
}

/// The window other than `but` that shows `link`'s game.
fn window_of(app: &AppHandle, link: &GameLink, but: &str) -> Option<WebviewWindow> {
    let games = app.state::<Games>();
    app_windows(app)
        .into_iter()
        .find(|(label, _)| label != but && games.of_window(label).same_game(link))
        .map(|(_, w)| w)
}

/// An account whose game is open.
#[derive(Debug, Serialize)]
pub struct AccountInGame {
    account_id: String,
    name: Option<String>,
    /// The asking window shows this game.
    here: bool,
    /// Another window shows it.
    elsewhere: bool,
}

/// The accounts whose games are open, from what the app knows: no game is
/// asked.
#[tauri::command]
pub fn accounts_in_game(
    app: AppHandle,
    window: tauri::Webview,
    link: Link,
    games: tauri::State<'_, Games>,
) -> Vec<AccountInGame> {
    let open = games.open();
    open.into_iter()
        .map(|(game, account_id, name)| AccountInGame {
            account_id,
            name,
            here: game.same_game(&link),
            elsewhere: window_of(&app, &game, window.label()).is_some(),
        })
        .collect()
}

/// Where an account came up.
#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ShownIn {
    ThisWindow,
    /// A window shows it already, or a new one was opened for it: that one is
    /// in front now.
    OtherWindow,
}

fn game_of(app: &AppHandle, account: &str) -> Result<GameLink, String> {
    let open = app.state::<Games>().open();
    open.into_iter()
        .find(|(_, a, _)| a == account)
        .map(|(link, _, _)| link)
        .ok_or_else(|| err_msg(app_messages::ACCOUNT_NOT_IN_GAME))
}

/// Makes the calling window show the game `account` is in. One account is
/// never in two windows: where another shows it, that one comes to the front.
/// A window that plays keeps its game, and the account gets its own window:
/// a search or a run belongs to the page that started it, and would go on
/// against the other account. `changing`: the page is writing to its game.
#[tauri::command]
pub async fn account_show(
    app: AppHandle,
    window: tauri::Webview,
    account: String,
    changing: bool,
) -> Result<ShownIn, String> {
    let link = game_of(&app, &account)?;
    if window_of(&app, &link, window.label()).is_some()
        || changing
        || app.state::<Games>().busy(window.label())
    {
        return account_window_open(app, account).await;
    }
    crate::show_game(&app, window.label(), &link);
    Ok(ShownIn::ThisWindow)
}

/// Opens the game `account` is in in a window of its own, or brings the one
/// that shows it to the front. Async for the same reason as
/// `agent::chat_open`.
#[tauri::command]
pub async fn account_window_open(app: AppHandle, account: String) -> Result<ShownIn, String> {
    let link = game_of(&app, &account)?;
    if let Some(w) = window_of(&app, &link, "") {
        crate::bring_forward(&w)?;
        return Ok(ShownIn::OtherWindow);
    }
    let taken = app.webview_windows();
    let label = (1..)
        .map(|n| format!("{ACCOUNT_WINDOW}{n}"))
        .find(|l| !taken.contains_key(l))
        .expect("numbers do not run out");
    // Before the page is up: its first call already reaches this game.
    app.state::<Games>().show(&label, &link);
    // An account id is digits; anything else is left out of the address, and
    // the page then waits for the game to say who it is.
    let known = account.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    let page =
        if known { format!("index.html?{ACCOUNT_PARAM}={account}") } else { "index.html".into() };
    let opened = crate::open_second_window(&app, &label, page, (1100.0, 750.0), (640.0, 540.0));
    if opened.is_err() {
        app.state::<Games>().forget_window(&label);
    }
    opened.map(|()| ShownIn::OtherWindow)
}

/// The calling window has a run, a drive or a search on (or not any more).
#[tauri::command]
pub fn window_busy(window: tauri::Webview, games: tauri::State<'_, Games>, on: bool) {
    games.set_busy(window.label(), on);
}

/// Whether another window has something on: what closes the app waits.
#[tauri::command]
pub fn other_windows_busy(
    app: AppHandle,
    window: tauri::Webview,
    games: tauri::State<'_, Games>,
) -> bool {
    app_windows(&app).iter().any(|(l, _)| l != window.label() && games.busy(l))
}

/// What closing a window does.
#[derive(Debug, PartialEq, Eq)]
enum OnClose {
    /// It closes, as any window.
    Close,
    /// It goes out of sight and plays on; the account list brings it back.
    Hide,
    /// The last one in sight, but another still plays: that one comes up.
    Show(String),
    /// Nothing is in sight any more: the app ends.
    Quit,
}

struct Shown {
    label: String,
    visible: bool,
    busy: bool,
}

/// `others` are the app's other windows. The main one is never closed while
/// another stays: the agent door is its.
fn on_close(label: &str, busy: bool, others: &[Shown]) -> OnClose {
    if others.is_empty() {
        return OnClose::Close;
    }
    if others.iter().any(|w| w.visible) {
        return if busy || label == MAIN_WINDOW { OnClose::Hide } else { OnClose::Close };
    }
    // Closing the window that plays, with nothing else in sight, quits: else
    // two of them would only ever swap places.
    match others.iter().find(|w| w.busy) {
        Some(w) if !busy => OnClose::Show(w.label.clone()),
        _ => OnClose::Quit,
    }
}

/// The app's window events ([`on_close`]).
pub fn on_window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    let label = window.label();
    if !holds_app(label) {
        return;
    }
    let app = window.app_handle();
    let games = app.state::<Games>();
    match event {
        tauri::WindowEvent::Destroyed => games.forget_window(label),
        tauri::WindowEvent::CloseRequested { api, .. } => {
            let others: Vec<Shown> = app_windows(app)
                .into_iter()
                .filter(|(l, _)| l != label)
                .map(|(label, w)| Shown {
                    visible: w.is_visible().unwrap_or(true),
                    busy: games.busy(&label),
                    label,
                })
                .collect();
            match on_close(label, games.busy(label), &others) {
                OnClose::Close => {}
                OnClose::Hide => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                OnClose::Show(other) => {
                    api.prevent_close();
                    let _ = window.hide();
                    if let Some(w) = app.get_webview_window(&other) {
                        let _ = crate::bring_forward(&w);
                    }
                }
                OnClose::Quit => {
                    api.prevent_close();
                    app.exit(0);
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(label: &str, visible: bool, busy: bool) -> Shown {
        Shown { label: label.into(), visible, busy }
    }

    #[test]
    fn the_only_window_closes_as_ever() {
        assert_eq!(on_close(MAIN_WINDOW, true, &[]), OnClose::Close);
    }

    #[test]
    fn a_window_that_plays_goes_out_of_sight_only() {
        let main = [w(MAIN_WINDOW, true, false)];
        assert_eq!(on_close("account1", true, &main), OnClose::Hide);
        assert_eq!(on_close("account1", false, &main), OnClose::Close);
        assert_eq!(on_close(MAIN_WINDOW, false, &[w("account1", true, false)]), OnClose::Hide);
    }

    #[test]
    fn the_last_window_in_sight_quits_unless_another_plays() {
        assert_eq!(on_close("account1", false, &[w(MAIN_WINDOW, false, false)]), OnClose::Quit);
        let plays = [w("account1", false, true)];
        assert_eq!(on_close(MAIN_WINDOW, false, &plays), OnClose::Show("account1".into()));
        assert_eq!(on_close(MAIN_WINDOW, true, &plays), OnClose::Quit, "they never swap for ever");
    }
}
