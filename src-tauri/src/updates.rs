//! Newer versions of the app: asked for, fetched and installed.
//!
//! One anonymous GET of the manifest `release:publish` puts on the newest
//! GitHub release (`docs/releasing.md`, "Updates"). It carries nothing about
//! the player or this PC. The installer comes from the same release, and
//! `tauri-plugin-updater` takes only one signed with the key whose public half
//! is in `tauri.conf.json`, for the version the manifest names.
//!
//! WHEN is the web UI's to say (`src/updates.tsx`): it asks at the start and
//! every few hours, and installs only while nothing of the app's is running.

use std::sync::Mutex;

use appconfig::app_messages::{self, UiMsg};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::app_events::UPDATE_PROGRESS_EVENT;

/// Another manifest than the released one, for trying an update out
/// (`docs/releasing.md`). A development version asks only with this set.
const URL_ENV: &str = "RUESTMEISTER_UPDATE_URL";

/// The newer version the last check found, and its installer once fetched.
#[derive(Default)]
pub struct Found(Mutex<Option<(Update, Option<Vec<u8>>)>>);

#[derive(Debug, Clone, Serialize)]
pub struct UpdateInfo {
    version: String,
    /// The version's entry of the release notes, as the manifest carries it.
    notes: String,
}

/// Whether this build asks: a release does, a `-dev` one only when pointed at
/// a manifest, and one without a key has nothing to check a signature with.
fn asks(version: &str, pubkey: &str, url: Option<&str>) -> bool {
    !pubkey.trim().is_empty() && (url.is_some() || !version.contains('-'))
}

fn url_named() -> Option<String> {
    std::env::var(URL_ENV).ok().filter(|u| !u.trim().is_empty())
}

fn pubkey(app: &AppHandle) -> String {
    let conf = app.config().plugins.0.get("updater");
    conf.and_then(|c| c.get("pubkey")).and_then(|k| k.as_str()).unwrap_or_default().to_string()
}

fn refused(what: &str, e: &dyn std::fmt::Display, key: &'static str) -> UiMsg {
    log::warn!("update: {what}: {e}");
    UiMsg::new(key)
}

/// The newer version there is, or null. An error where the ask itself failed
/// (offline, no answer): the caller decides whether anybody hears of it.
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    found: State<'_, Found>,
) -> Result<Option<UpdateInfo>, UiMsg> {
    let url = url_named();
    if !asks(&app.package_info().version.to_string(), &pubkey(&app), url.as_deref()) {
        return Ok(None);
    }
    let failed = |e: &dyn std::fmt::Display| refused("check", e, app_messages::UPDATE_CHECK_FAILED);
    let mut builder = app.updater_builder();
    if let Some(url) = url {
        let url = url.parse().map_err(|e| failed(&e))?;
        builder = builder.endpoints(vec![url]).map_err(|e| failed(&e))?;
    }
    let updater = builder.build().map_err(|e| failed(&e))?;
    let update = updater.check().await.map_err(|e| failed(&e))?;
    let mut held = found.0.lock().unwrap();
    let Some(update) = update else {
        *held = None;
        return Ok(None);
    };
    let info = UpdateInfo {
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
    };
    // Asked again while its installer is here: that one stays.
    if held.as_ref().is_none_or(|(had, _)| had.version != update.version) {
        *held = Some((update, None));
    }
    Ok(Some(info))
}

/// Fetches the found version's installer and checks its signature; says how
/// far it is (`UPDATE_PROGRESS_EVENT`, percent). Nothing is installed.
#[tauri::command]
pub async fn update_download(app: AppHandle, found: State<'_, Found>) -> Result<(), UiMsg> {
    let update = match &*found.0.lock().unwrap() {
        None => return Err(UiMsg::new(app_messages::UPDATE_GONE)),
        Some((_, Some(_))) => return Ok(()),
        Some((update, None)) => update.clone(),
    };
    let (mut got, mut said) = (0u64, 0u64);
    let bytes = update
        .download(
            |chunk, total| {
                got += chunk as u64;
                let percent = total.filter(|t| *t > 0).map_or(0, |t| (got * 100 / t).min(100));
                if percent > said {
                    said = percent;
                    let _ = app.emit(UPDATE_PROGRESS_EVENT, percent);
                }
            },
            || {},
        )
        .await
        .map_err(|e| refused("download", &e, app_messages::UPDATE_DOWNLOAD_FAILED))?;
    let mut held = found.0.lock().unwrap();
    if let Some((_, installer)) = held.as_mut().filter(|(had, _)| had.version == update.version) {
        *installer = Some(bytes);
    }
    Ok(())
}

/// Closes the app, installs the fetched version over it and starts it again.
/// Answers only where that failed.
#[tauri::command]
pub async fn update_install(found: State<'_, Found>) -> Result<(), UiMsg> {
    let held = found.0.lock().unwrap().clone();
    let Some((update, Some(bytes))) = held else {
        return Err(UiMsg::new(app_messages::UPDATE_GONE));
    };
    log::info!("update: installing {} over {}", update.version, update.current_version);
    update.install(bytes).map_err(|e| refused("install", &e, app_messages::UPDATE_INSTALL_FAILED))
}

#[cfg(test)]
mod tests {
    use super::asks;

    /// The plugin reads its settings as the app starts: a wrong one would keep
    /// the app from opening at all.
    #[test]
    fn the_plugin_takes_the_app_s_settings() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let conf: tauri_plugin_updater::Config =
            serde_json::from_value(conf["plugins"]["updater"].clone()).unwrap();
        assert!(conf.require_signed_version);
        assert!(conf.endpoints.iter().all(|u| u.scheme() == "https"));
    }

    #[test]
    fn a_release_asks_and_a_development_version_only_when_pointed_somewhere() {
        assert!(asks("0.7.0", "key", None));
        assert!(!asks("0.7.1-dev", "key", None));
        assert!(asks("0.7.1-dev", "key", Some("http://127.0.0.1:1/latest.json")));
        assert!(!asks("0.7.0", "", None), "no key: nothing could be checked");
        assert!(!asks("0.7.0", " ", Some("http://127.0.0.1:1/latest.json")));
    }
}
