//! The in-game lock, set from the app's champion menu. The game's command
//! TOGGLES the lock (SSOT `paths._heroLockCommandComment`), so each champion
//! is read first, sent only when it differs from what is asked, and read
//! back: a send the game ignored is reported, never assumed.

use gamelink::surface::surface;
use gamelink::GameLink;
use serde_json::Value;
use tauri::State;

/// A champion's in-game lock now; None when the record does not read.
async fn locked(link: &GameLink, id: i64) -> Result<Option<bool>, String> {
    let p = &surface().paths;
    let rec = link
        .inspect_members(&format!("{}.{id}", p.hero_by_id))
        .await
        .map_err(appconfig::link_rejection)?;
    Ok(rec.get(&p.hero_locked_field).and_then(Value::as_bool))
}

/// Locks (or unlocks) every champion of `hero_ids` in the game. Answers the
/// ids whose lock does not read as asked afterwards (gone, or the game
/// refused); empty = all set. Champions already as asked are left alone.
#[tauri::command]
pub async fn set_hero_locks(
    link: State<'_, GameLink>,
    account: String,
    hero_ids: Vec<i64>,
    locked_on: bool,
) -> Result<Vec<i64>, String> {
    let link = &*link;
    crate::playing(link, &account).await?;
    let cmd = &surface().paths.hero_lock_command;
    let mut missed = Vec::new();
    for id in hero_ids {
        match locked(link, id).await? {
            Some(now) if now == locked_on => continue,
            Some(_) => {}
            None => {
                missed.push(id);
                continue;
            }
        }
        // needUpdate true: the probed form, the one that reaches the server.
        link.game_command_raw(cmd, &[&id.to_string(), "true"])
            .await
            .map_err(appconfig::link_rejection)?;
        // The game takes the toggle a moment later: read it back until it
        // shows, or the read-back window is over.
        let shown = crate::leveling::read_back(|| async move {
            Ok((locked(link, id).await? == Some(locked_on)).then_some(()))
        })
        .await?;
        if shown.is_none() {
            missed.push(id);
        }
    }
    Ok(missed)
}
