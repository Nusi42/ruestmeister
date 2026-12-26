//! A champion as a 3D model, and the scene their faction stands in, off the
//! game's own files on this PC (`gameart`). Nothing is shipped and the game
//! does not have to run. Both answers are the raw pack `plaCast/viewer/pack.ts`
//! reads (`docs/champion-models.md`).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use appconfig::{app_messages, err_msg};
use gameart::{ArtError, Library, LookOf, Pack};
use gamelink::surface::surface;
use tauri::ipc::Response;
use tauri::{Manager, State};

use crate::ConfigState;

/// Which models and scene each champion has, as the client's own copy of the
/// game data says (`gameart::looks`), and the game folder it was read for.
static LOOKS: Mutex<Option<(PathBuf, HashMap<u32, LookOf>)>> = Mutex::new(None);

/// The looks of a champion, by any of their type ids; none for one the game
/// data does not know. A champion missing from the copy held is looked for in
/// the client's newest one: the game may have added them since.
fn look_of(build: &Path, type_id: u32) -> LookOf {
    let base = surface().battle.skill_kit.base_type(i64::from(type_id));
    let Ok(base) = u32::try_from(base) else { return LookOf::default() };
    let mut held = LOOKS.lock().unwrap_or_else(|e| e.into_inner());
    let known = held.as_ref().filter(|(of, _)| of == build).and_then(|(_, l)| l.get(&base));
    if let Some(look) = known {
        return look.clone();
    }
    let looks = gameart::looks(build);
    let look = looks.get(&base).cloned().unwrap_or_default();
    *held = Some((build.to_owned(), looks));
    look
}

/// The list of the game's files, kept for as long as it fits them.
#[derive(Default)]
pub(crate) struct ModelLibrary(Mutex<Option<(PathBuf, Arc<Library>)>>);

impl ModelLibrary {
    /// The list for `build`, made anew where the files moved on or the one
    /// held is still `behind`, the list that lacked something. The lock is
    /// held meanwhile: a second reader waits for the same new list.
    fn of(
        &self,
        build: &Path,
        saved: &Path,
        behind: Option<&Arc<Library>>,
    ) -> gameart::Result<Arc<Library>> {
        let mut held = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((of, library)) = held.as_ref() {
            let lacks = behind.is_some_and(|b| Arc::ptr_eq(b, library));
            if !lacks && of == build && library.is_current(build) {
                return Ok(library.clone());
            }
        }
        if behind.is_some() {
            let _ = std::fs::remove_file(saved);
        }
        let library = Arc::new(Library::open(build, saved)?);
        *held = Some((build.to_owned(), library.clone()));
        Ok(library)
    }
}

/// The model of one form, or the message that says why there is none.
fn model_of(names: &[String], form: usize) -> Result<&str, &'static str> {
    let none =
        if names.is_empty() { app_messages::MODEL_UNKNOWN } else { app_messages::MODEL_NO_FORM };
    names.get(form).map(String::as_str).ok_or(none)
}

/// The scene a champion stands in: their own, else their faction's.
fn scene_of(own: Option<String>, faction: Option<&str>) -> Option<String> {
    own.or_else(|| surface().showcase.scene_by_faction.get(faction?).cloned())
}

/// A pack that could not be made, as the page is told.
enum Failed {
    /// The message to show.
    Said(&'static str),
    Art(ArtError),
}

impl From<ArtError> for Failed {
    fn from(e: ArtError) -> Self {
        Self::Art(e)
    }
}

/// Reads one pack on a thread of its own. A failed read looks at the folders
/// again where the list could be behind a download; what this version cannot
/// read stays unreadable in a new list.
async fn read(
    app: tauri::AppHandle,
    config: State<'_, ConfigState>,
    make: impl Fn(&Path, &Library) -> Result<Pack, Failed> + Send + 'static,
) -> Result<Response, String> {
    let config = config.config.lock().unwrap().clone();
    let build =
        config.effective_game_dir().ok_or_else(|| err_msg(app_messages::GAME_FOLDER_UNSET))?;
    tauri::async_runtime::spawn_blocking(move || {
        // Temporary: where Windows cleared it, the list is made again.
        let saved = std::env::temp_dir().join("ruestmeister-game-files.json");
        let state = app.state::<ModelLibrary>();
        let library = state.of(&build, &saved, None)?;
        let pack = match make(&build, &library) {
            Err(Failed::Art(e))
                if !matches!(e, ArtError::Unsupported(_)) && library.may_be_behind() =>
            {
                make(&build, &*state.of(&build, &saved, Some(&library))?)
            }
            other => other,
        };
        pack.map(|p| Response::new(p.into_bytes()))
    })
    .await
    .map_err(appconfig::internal)?
    .map_err(|e: Failed| {
        err_msg(match e {
            Failed::Said(message) => message,
            Failed::Art(e) => {
                log::warn!("champion model: {e}");
                match e {
                    ArtError::Missing(_) => app_messages::MODEL_NOT_HERE,
                    _ => app_messages::MODEL_UNREADABLE,
                }
            }
        })
    })
}

/// The model of one form (0 or 1) of a champion type.
#[tauri::command]
pub(crate) async fn champion_model(
    app: tauri::AppHandle,
    config: State<'_, ConfigState>,
    type_id: u32,
    form: usize,
) -> Result<Response, String> {
    read(app, config, move |build, library| {
        let names = look_of(build, type_id).models;
        let name = model_of(&names, form).map_err(Failed::Said)?;
        let mut pack = gameart::champion(library, name)?;
        pack.forms = names.len();
        Ok(pack)
    })
    .await
}

/// The scene the game shows a champion type in, or another faction's `scene`.
#[tauri::command]
pub(crate) async fn champion_scene(
    app: tauri::AppHandle,
    config: State<'_, ConfigState>,
    type_id: u32,
    scene: Option<String>,
) -> Result<Response, String> {
    let faction = crate::damage::hero_row_of(i64::from(type_id)).and_then(|h| h.faction.clone());
    read(app, config, move |build, library| {
        let name = match &scene {
            Some(asked) => {
                surface().showcase.scene_by_faction.values().find(|s| *s == asked).cloned()
            }
            None => scene_of(look_of(build, type_id).scene, faction.as_deref()),
        };
        let name = name.ok_or(Failed::Said(app_messages::MODEL_UNKNOWN))?;
        Ok(gameart::scene(library, &name)?)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A scene of their own wins over the faction's, and a form that is not
    /// there says why.
    #[test]
    fn finds_the_forms_and_the_scene() {
        for (faction, scene) in &surface().showcase.scene_by_faction {
            assert_eq!(scene_of(None, Some(faction)).as_ref(), Some(scene));
            assert_eq!(scene_of(Some("own".into()), Some(faction)).as_deref(), Some("own"));
        }
        assert_eq!(scene_of(None, None), None);
        let one = ["one".to_owned()];
        assert_eq!(model_of(&[], 0), Err(app_messages::MODEL_UNKNOWN));
        assert_eq!(model_of(&one, 0), Ok("one"));
        assert_eq!(model_of(&one, 1), Err(app_messages::MODEL_NO_FORM));
    }
}
