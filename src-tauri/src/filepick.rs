//! The native folder/file pickers (Settings' install paths, the backup folder,
//! a team file to share or take in).
//!
//! `rfd` directly rather than `tauri-plugin-dialog`: the plugin still pins an
//! rfd on gtk 0.18 while tauri 2.13 is on gtk 0.19, and Cargo refuses two
//! `links = "gtk-3"` in one lockfile even on Windows, where neither builds.

use std::path::Path;

use rfd::AsyncFileDialog;
use serde::Deserialize;
use tauri::WebviewWindow;

/// One "files of this kind" line in the picker, as the plugin spelled it.
#[derive(Deserialize)]
pub struct Filter {
    name: String,
    extensions: Vec<String>,
}

/// The dialog for `start`: a folder opens there; a file path (or a bare
/// name) opens in its folder with that name filled in.
fn dialog(window: &WebviewWindow, start: Option<&str>, filters: &[Filter]) -> AsyncFileDialog {
    let mut d = AsyncFileDialog::new().set_parent(window);
    if let Some(start) = start.filter(|s| !s.is_empty()) {
        let p = Path::new(start);
        if p.is_dir() {
            d = d.set_directory(p);
        } else {
            if let Some(dir) = p.parent().filter(|d| !d.as_os_str().is_empty()) {
                d = d.set_directory(dir);
            }
            if let Some(name) = p.file_name() {
                d = d.set_file_name(name.to_string_lossy());
            }
        }
    }
    for f in filters {
        d = d.add_filter(&f.name, &f.extensions);
    }
    d
}

/// A folder (`directory`) or one existing file; `None` when the user cancels.
#[tauri::command]
pub async fn pick_path(
    window: WebviewWindow,
    directory: bool,
    default_path: Option<String>,
    filters: Vec<Filter>,
) -> Option<String> {
    let d = dialog(&window, default_path.as_deref(), &filters);
    let picked = if directory { d.pick_folder().await } else { d.pick_file().await };
    picked.map(|h| h.path().to_string_lossy().into_owned())
}

/// Where to write a new file; `None` when the user cancels.
#[tauri::command]
pub async fn pick_save_path(
    window: WebviewWindow,
    default_path: Option<String>,
    filters: Vec<Filter>,
) -> Option<String> {
    let d = dialog(&window, default_path.as_deref(), &filters);
    d.save_file().await.map(|h| h.path().to_string_lossy().into_owned())
}
