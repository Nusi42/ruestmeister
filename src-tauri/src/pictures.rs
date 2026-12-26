//! The game's pictures, taken from the player's own installed game.
//!
//! The app ships none (`src/shippedArt.ts` says who may). What it ships is a
//! map of which bundle holds which picture (`picture-files.json`, written by
//! `npm run art:sync`), and `gameart` cuts them out: the game does not have to
//! run, and a picture is the one the game draws, never a near match. The page
//! asks for one by an address of the `gameart` scheme; the first ask opens the
//! bundle and keeps all its pictures as files, so each bundle is read once per
//! game update.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{Manager, State};

use crate::ConfigState;

/// Bundles read at once: each takes some memory for its sheets.
const READERS: usize = 4;

/// A sprite and what it ships as.
#[derive(Deserialize)]
#[serde(untagged)]
enum Entry {
    /// Under the last part of its path.
    Own(String),
    /// The path, then the names.
    Named(Vec<String>),
}

impl Entry {
    fn path(&self) -> &str {
        match self {
            Self::Own(p) => p,
            Self::Named(all) => all.first().map_or("", String::as_str),
        }
    }
    fn names(&self) -> Vec<&str> {
        match self {
            Self::Own(p) => vec![p.rsplit('/').next().unwrap_or(p)],
            Self::Named(all) => all.iter().skip(1).map(String::as_str).collect(),
        }
    }
}

/// Kind → bundle → its sprites.
type Families = BTreeMap<String, BTreeMap<String, Vec<Entry>>>;

fn families() -> &'static Families {
    static MAP: OnceLock<Families> = OnceLock::new();
    MAP.get_or_init(|| {
        const RAW: &str = include_str!(concat!(env!("OUT_DIR"), "/picture-files.json"));
        #[derive(Deserialize)]
        struct File {
            families: Families,
        }
        serde_json::from_str::<File>(RAW).map(|f| f.families).unwrap_or_default()
    })
}

/// One bundle of this PC's game.
struct Source {
    /// Its name in the map.
    bundle: String,
    file: PathBuf,
    /// The folder its pictures are kept in: another file, another folder.
    folder: String,
    /// Held while it is read, so the pictures of one list open it once.
    reading: Mutex<()>,
}

/// What this PC's game holds.
struct Index {
    build: PathBuf,
    /// Kind, picture → its bundle.
    held: HashMap<(&'static str, &'static str), Arc<Source>>,
}

/// The pictures' state: what the game holds and where they are kept.
#[derive(Default)]
pub(crate) struct Pictures {
    index: Mutex<Option<Arc<Index>>>,
}

/// A steady short name for a file: FNV-1a over its path.
fn folder_of(file: &Path) -> String {
    let text = file.to_string_lossy();
    let hash = text
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3));
    format!("{hash:016x}")
}

fn index_of(build: &Path) -> Index {
    let asked: HashSet<String> =
        families().values().flat_map(|f| f.keys()).map(|b| b.to_ascii_lowercase()).collect();
    let files = gameart::bundle_files(build, |name| asked.contains(name));
    let sources: HashMap<String, Arc<Source>> = files
        .into_iter()
        .map(|(name, file)| {
            let folder = folder_of(&file);
            (name.clone(), Arc::new(Source { bundle: name, file, folder, reading: Mutex::new(()) }))
        })
        .collect();
    let mut held = HashMap::new();
    for (kind, bundles) in families() {
        for (bundle, entries) in bundles {
            let Some(source) = sources.get(&bundle.to_ascii_lowercase()) else { continue };
            for name in entries.iter().flat_map(Entry::names) {
                held.insert((kind.as_str(), name), source.clone());
            }
        }
    }
    Index { build: build.to_owned(), held }
}

/// Where the pictures are kept: beside the log, not in the synced app data.
fn kept_in(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|d| d.join("pictures"))
}

/// Clears the folders of bundles the game has replaced. Only names this module
/// makes are touched.
fn drop_old(root: &Path, index: &Index) {
    let current: HashSet<&str> = index.held.values().map(|s| s.folder.as_str()).collect();
    for entry in std::fs::read_dir(root).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let ours = name.len() == 16 && name.bytes().all(|b| b.is_ascii_hexdigit());
        if ours && !current.contains(name) {
            if let Err(e) = std::fs::remove_dir_all(entry.path()) {
                log::debug!("pictures: {name} was not cleared: {e}");
            }
        }
    }
}

/// Which pictures the game on this PC holds, for the page to ask for.
#[derive(Serialize, Default)]
pub(crate) struct GamePictures {
    /// Kind → picture → the folder its address starts with.
    kinds: BTreeMap<&'static str, BTreeMap<&'static str, String>>,
}

#[tauri::command]
pub(crate) async fn game_pictures(
    app: tauri::AppHandle,
    config: State<'_, ConfigState>,
) -> Result<GamePictures, String> {
    let build = config.config.lock().unwrap().effective_game_dir();
    let Some(build) = build else { return Ok(GamePictures::default()) };
    tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        let index = Arc::new(index_of(&build));
        let mut out = GamePictures::default();
        for ((kind, name), source) in &index.held {
            out.kinds.entry(kind).or_default().insert(name, source.folder.clone());
        }
        log::info!(
            "pictures: {} in the game's files at {} ({:.0?})",
            index.held.len(),
            index.build.display(),
            started.elapsed()
        );
        // A game folder that holds none is a wrong one, not an emptied game.
        if !index.held.is_empty() {
            if let Some(root) = kept_in(&app) {
                drop_old(&root, &index);
            }
        }
        *app.state::<Pictures>().index.lock().unwrap() = Some(index);
        out
    })
    .await
    .map_err(appconfig::internal)
}

/// The picture's file, made with all others of its bundle where it is missing.
fn picture(root: &Path, index: &Index, kind: &str, name: &str) -> Option<Vec<u8>> {
    // Only names of the map lead to a file: an address is not a path.
    let source = index.held.get(&(kind, name))?;
    let folder = root.join(&source.folder);
    let file = folder.join(kind).join(format!("{name}.png"));
    if let Ok(png) = std::fs::read(&file) {
        return Some(png);
    }
    let _one = source.reading.lock().unwrap_or_else(|e| e.into_inner());
    if !file.is_file() {
        if let Err(e) = read_bundle(source, &folder) {
            log::warn!("pictures: {}: {e}", source.bundle);
        }
    }
    std::fs::read(&file).ok()
}

/// Writes every picture the map names in this bundle.
fn read_bundle(source: &Source, folder: &Path) -> Result<(), String> {
    let mut wanted: HashMap<&str, Vec<(&str, &str)>> = HashMap::new();
    for (kind, bundles) in families() {
        let mine = bundles.iter().filter(|(b, _)| b.eq_ignore_ascii_case(&source.bundle));
        for entry in mine.flat_map(|(_, entries)| entries) {
            let to = wanted.entry(entry.path()).or_default();
            to.extend(entry.names().into_iter().map(|n| (kind.as_str(), n)));
        }
    }
    let sprites = gameart::sprites(&source.file, |path| wanted.contains_key(path))
        .map_err(|e| e.to_string())?;
    for sprite in sprites {
        let png = png_of(&sprite).map_err(|e| e.to_string())?;
        for (kind, name) in &wanted[sprite.path.as_str()] {
            let dir = folder.join(kind);
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            // Atomic: another request may be reading.
            appconfig::write_atomic(&dir.join(format!("{name}.png")), &png)
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn png_of(sprite: &gameart::Sprite) -> Result<Vec<u8>, png::EncodingError> {
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, sprite.width, sprite.height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(&sprite.rgba)?;
    Ok(out)
}

/// `/<folder>/<kind>/<name>.png` → kind and name. The folder only makes a
/// redrawn picture a new address.
fn asked(path: &str) -> Option<(&str, &str)> {
    let mut parts = path.trim_start_matches('/').split('/');
    let (_folder, kind, name) = (parts.next()?, parts.next()?, parts.next()?);
    parts.next().is_none().then_some((kind, name.strip_suffix(".png")?))
}

/// Answers one address of the scheme.
pub(crate) fn serve(
    app: &tauri::AppHandle,
    request: &Request<Vec<u8>>,
    answer: tauri::UriSchemeResponder,
) {
    static TURNS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(READERS);
    let app = app.clone();
    let path = request.uri().path().to_owned();
    tauri::async_runtime::spawn(async move {
        let turn = TURNS.acquire().await;
        let png = tauri::async_runtime::spawn_blocking(move || {
            let (kind, name) = asked(&path)?;
            let index = app.state::<Pictures>().index.lock().unwrap().clone()?;
            picture(&kept_in(&app)?, &index, kind, name)
        })
        .await
        .ok()
        .flatten();
        drop(turn);
        let made = Response::builder()
            // The page draws them on its pictures and videos too.
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
        let made = match png {
            Some(png) => made
                .header(header::CONTENT_TYPE, "image/png")
                .header(header::CACHE_CONTROL, "max-age=31536000, immutable")
                .body(png),
            None => made.status(StatusCode::NOT_FOUND).body(Vec::new()),
        };
        answer.respond(made.expect("a plain answer"));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_map_names_each_picture_once() {
        for kind in ["relics", "blessings-small", "masteries", "champs", "skills", "gear", "sets"] {
            let bundles = families().get(kind).unwrap_or_else(|| panic!("no {kind}"));
            let mut seen = HashSet::new();
            for name in bundles.values().flatten().flat_map(Entry::names) {
                assert!(seen.insert(name), "{kind}/{name} twice");
                assert!(!name.contains(['/', '\\', '.', ':']), "{kind}/{name} is no file name");
            }
            assert!(!seen.is_empty(), "{kind} is empty");
        }
    }

    #[test]
    fn an_address_is_a_kind_and_a_name() {
        assert_eq!(asked("/00ff/relics/12.png"), Some(("relics", "12")));
        assert_eq!(asked("/00ff/relics/12"), None);
        assert_eq!(asked("/00ff/relics/../12.png"), None);
    }

    /// The way of a page's request on this PC's own game, into a scratch
    /// folder: `cargo test -p ruestmeister --release --lib this_pc -- --ignored --nocapture`.
    #[test]
    #[ignore = "needs the installed game"]
    fn this_pcs_game_holds_the_pictures() {
        let build = gameart::find_game().expect("the game is installed");
        let root =
            std::env::temp_dir().join(format!("ruestmeister-pictures-{}", std::process::id()));
        let started = std::time::Instant::now();
        let index = index_of(&build);
        println!("listed {} in {:.0?}", index.held.len(), started.elapsed());
        for (kind, bundles) in families() {
            let started = std::time::Instant::now();
            let names: Vec<&str> =
                bundles.values().flatten().flat_map(Entry::names).take(1500).collect();
            let got = names.iter().filter(|n| picture(&root, &index, kind, n).is_some()).count();
            println!("{kind}: {got} of {} in {:.1?}", names.len(), started.elapsed());
            assert!(got * 10 >= names.len() * 9, "{kind} is mostly missing");
        }
        std::fs::remove_dir_all(&root).expect("our own scratch folder");
    }
}
