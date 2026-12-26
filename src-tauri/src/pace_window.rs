//! The pace graph's own window: the Turns card's
//! graph, made large or moved to a second screen. It holds no numbers of
//! its own: the main window hands them over by event (`PACE_DATA_EVENT`,
//! asked for with `PACE_READY_EVENT` when the window has loaded), so the
//! window draws exactly what the card draws (`src/paceWindow/`).

use appconfig::PACE_WINDOW;
use tauri::Manager;

/// Opens the pace window, or brings the open one to the front. Async for the
/// same reason as `search_tree_open`: a sync command would block the event
/// loop the webview's creation waits on.
#[tauri::command]
pub(crate) async fn pace_open(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(PACE_WINDOW) {
        return crate::bring_forward(&w);
    }
    let page = format!("index.html?window={PACE_WINDOW}");
    crate::open_second_window(&app, PACE_WINDOW, page, (900.0, 560.0), (420.0, 300.0))
}
