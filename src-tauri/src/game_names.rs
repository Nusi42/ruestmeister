//! The game's own names in the language of the GAME CLIENT — champions,
//! skills and their texts, effects, gear sets, relics, blessings, masteries,
//! factions, places, difficulties, stats and the few catalog words that are
//! game words. The built-in corpora are English and stay the FALLBACK for
//! every name the store lacks.
//!
//! One document in the app data folder (`game-names.json`), one entry per
//! client language, so switching the game back to a language read before is
//! instant. The language is the client's own culture (`de-DE`), read through
//! the bridge (`/localize-many` with no keys answers it alone).
//!
//! When it reads (out of a fight, through the battle poller):
//! - once per game session the culture is asked (one cheap hop);
//! - a language with no entry, or one read under another game version, is
//!   read whole: the hero, skill and skill-text maps (one hop each, ~0.2 s of
//!   the client's main thread) and the keyed texts in small batches with a
//!   breath between them, pausing while a fight is on;
//! - a language that has an entry is just made the active one;
//! - Settings › "Read names again" (and its agent tool) reads at once.
//!
//! What the app shows is the ACTIVE entry, installed into
//! [`gamelink::names`] where every surface that shows a game name asks; the
//! battle board's own name caches are dropped whenever it changes or the game
//! goes away, so a fight after a language switch reads the new names.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex, OnceLock, RwLock};

use appconfig::UiMsg;
use gamelink::surface::surface;
use gamelink::GameLink;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::Emitter;

use crate::app_events::GAME_NAMES_EVENT;
use crate::session_once::SessionOnce;
use crate::stored_file;

const FILE_NAME: &str = "game-names.json";
/// The file's content, as the log names it.
const WHAT: &str = "game names";
/// The stored shape's version. A change to the shape bumps it and adds a
/// migration step to [`Stored::from_value`] — the one loader.
const VERSION: u32 = 1;
/// Keys per `/localize-many` hop: each is one Localize call on the client's
/// main thread (~70 µs), and the query must stay well inside a URL.
const KEY_BATCH: usize = 60;
/// The pause between two batches — the client keeps its frames.
const BREATH: std::time::Duration = std::time::Duration::from_millis(250);

/// One client language's names, stored as the live table holds them.
type Lang = gamelink::names::Names;

/// The stored document.
#[derive(Default, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Stored {
    version: u32,
    /// The language the game showed last — the one the app shows.
    #[serde(default)]
    current: Option<String>,
    #[serde(default)]
    languages: BTreeMap<String, Lang>,
}

impl Stored {
    /// THE loader of the stored file: every shape it ever had comes in here,
    /// and only the live shape goes out. Version 1 is the first.
    fn from_value(raw: Value) -> Stored {
        stored_file::decode(raw, VERSION, WHAT).unwrap_or_else(Stored::fresh)
    }

    fn fresh() -> Stored {
        Stored { version: VERSION, ..Stored::default() }
    }
}

fn store() -> &'static RwLock<Stored> {
    static STORE: OnceLock<RwLock<Stored>> = OnceLock::new();
    STORE.get_or_init(|| RwLock::new(Stored::fresh()))
}

static PATH: OnceLock<PathBuf> = OnceLock::new();

/// Reads the stored file from `dir` (the app data folder) and shows its
/// current language. Called once at start; a missing file is nothing read yet.
pub(crate) fn load(dir: Option<&Path>) {
    let Some(dir) = dir else { return };
    let path = dir.join(FILE_NAME);
    let _ = PATH.set(path.clone());
    let Some(raw) = stored_file::read(&path, WHAT) else { return };
    let stored = Stored::from_value(raw);
    log::info!("game names: {} language(s), showing {:?}", stored.languages.len(), stored.current);
    *store().write().unwrap_or_else(|p| p.into_inner()) = stored;
    install_current();
}

fn save(stored: &Stored) {
    if let Some(path) = PATH.get() {
        stored_file::save(path, WHAT, stored);
    }
}

/// Puts the current language's names where every surface reads them, and
/// drops the battle board's name caches so its next read follows.
fn install_current() {
    let names = {
        let s = store().read().unwrap_or_else(|p| p.into_inner());
        s.current.as_ref().and_then(|lang| s.languages.get(lang).map(|l| to_names(lang, l)))
    };
    gamelink::names::install(names.map(Arc::new));
    autopilot::battle::forget_names();
}

fn to_names(lang: &str, l: &Lang) -> Lang {
    Lang { lang: lang.to_string(), ..l.clone() }
}

// --------------------------------- status ----------------------------------

/// Where a running read stands.
#[derive(Serialize, Clone, Copy, Debug, Default)]
pub struct Progress {
    pub done: u32,
    pub total: u32,
}

/// What Settings shows, and what the event carries.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct GameNamesStatus {
    /// The language shown, as the client names it; None = English built-in.
    lang: Option<String>,
    /// Every language the store holds.
    languages: Vec<String>,
    /// When the shown language was read.
    read_at_ms: Option<u64>,
    /// Set while a read runs.
    reading: Option<Progress>,
    /// Why the last read stopped, when it failed.
    error: Option<UiMsg>,
}

static PROGRESS: Mutex<Option<Progress>> = Mutex::new(None);
static LAST_ERROR: Mutex<Option<UiMsg>> = Mutex::new(None);

fn status() -> GameNamesStatus {
    let s = store().read().unwrap_or_else(|p| p.into_inner());
    GameNamesStatus {
        lang: s.current.clone(),
        languages: s.languages.keys().cloned().collect(),
        read_at_ms: s.current.as_ref().and_then(|c| s.languages.get(c)).map(|l| l.read_at_ms),
        reading: *PROGRESS.lock().unwrap_or_else(|p| p.into_inner()),
        error: LAST_ERROR.lock().unwrap_or_else(|p| p.into_inner()).clone(),
    }
}

fn announce(app: &tauri::AppHandle) {
    if let Err(e) = app.emit(GAME_NAMES_EVENT, status()) {
        log::warn!("game names event not sent: {e}");
    }
}

fn set_progress(app: &tauri::AppHandle, p: Option<Progress>) {
    *PROGRESS.lock().unwrap_or_else(|p| p.into_inner()) = p;
    announce(app);
}

/// What the UI keeps: the texts it lays over its own tables and the skill
/// names (the masteries' names are skill names). Champion names, skill texts
/// and factions reach it already laid over, through the commands that serve
/// them.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameNamesForUi {
    status: GameNamesStatus,
    texts: BTreeMap<String, String>,
    skills: HashMap<String, String>,
    /// What each mastery does, by its id.
    mastery_texts: HashMap<String, String>,
}

#[tauri::command]
pub fn game_names() -> GameNamesForUi {
    let names = gamelink::names::active();
    let (first, last) = surface().battle.skill_kit.mastery_id_range;
    GameNamesForUi {
        status: status(),
        texts: names.as_ref().map(|n| n.texts.clone()).unwrap_or_default(),
        skills: names
            .as_ref()
            .map(|n| n.skills.iter().map(|(k, v)| (k.to_string(), v.clone())).collect())
            .unwrap_or_default(),
        mastery_texts: names
            .map(|n| {
                let texts = n.skill_texts.range(first..=last);
                texts.map(|(k, v)| (k.to_string(), v.clone())).collect()
            })
            .unwrap_or_default(),
    }
}

/// Reads the client language's names again now (Settings, the agent tool).
/// Answers when the read is done. A read already running (the poller's, which
/// may only have checked the language) is waited out, then this one reads.
#[tauri::command]
pub async fn game_names_read(
    app: tauri::AppHandle,
    link: tauri::State<'_, GameLink>,
    flag: tauri::State<'_, Arc<crate::BattleFlag>>,
) -> Result<GameNamesStatus, String> {
    while !ONCE.claim() {
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
    let result = refresh(&link, &app, &flag, true).await;
    ONCE.release();
    result.map(|()| status()).map_err(|e| e.into_rejection())
}

// --------------------------------- reading ---------------------------------

static ONCE: SessionOnce = SessionOnce::new();

/// Checks the client's language once per game session, reading its names
/// when the store has none for it — called by the battle poller while the
/// client is up and NOT in a fight. `in_battle` is the poller's flag: the
/// batched part waits on it.
pub(crate) fn maybe_refresh(
    link: &GameLink,
    app: &tauri::AppHandle,
    in_battle: Arc<crate::BattleFlag>,
) {
    if !ONCE.begin() {
        return;
    }
    let (link, app) = (link.clone(), app.clone());
    tauri::async_runtime::spawn(async move {
        let read = refresh(&link, &app, &in_battle, false).await;
        if let Err(e) = &read {
            log::info!("game names deferred: {e:?}");
        }
        ONCE.end(read.is_ok());
    });
}

/// The client went away: the next session asks its language again (the
/// player may have switched it), and the battle board forgets its names.
pub(crate) fn game_gone() {
    autopilot::battle::forget_names();
    ONCE.session_over();
}

/// The client's culture, as `/localize-many` reports it.
async fn culture(link: &GameLink) -> Result<String, UiMsg> {
    let v = link.fetch_raw("/localize-many", &[]).await.map_err(|e| appconfig::link_msg(&e))?;
    v.get("culture")
        .and_then(Value::as_str)
        .filter(|c| !c.is_empty())
        .map(str::to_string)
        .ok_or_else(|| {
            UiMsg::new(appconfig::app_messages::GAME_ODD_ANSWER).with("error", "no culture")
        })
}

async fn refresh(
    link: &GameLink,
    app: &tauri::AppHandle,
    in_battle: &crate::BattleFlag,
    force: bool,
) -> Result<(), UiMsg> {
    let result = refresh_inner(link, app, in_battle, force).await;
    *LAST_ERROR.lock().unwrap_or_else(|p| p.into_inner()) = result.as_ref().err().cloned();
    set_progress(app, None);
    result
}

async fn refresh_inner(
    link: &GameLink,
    app: &tauri::AppHandle,
    in_battle: &crate::BattleFlag,
    force: bool,
) -> Result<(), UiMsg> {
    let lang = culture(link).await?;
    let version = link.status().await.ok().and_then(|s| s.game);
    let mark = keys_mark();
    let have = {
        let s = store().read().unwrap_or_else(|p| p.into_inner());
        s.languages.get(&lang).map(|l| (l.game_version.clone(), l.keys_mark))
    };
    let fresh = matches!(&have, Some((v, m)) if (version.is_none() || *v == version) && *m == mark);
    if fresh && !force {
        let changed = {
            let mut s = store().write().unwrap_or_else(|p| p.into_inner());
            let changed = s.current.as_deref() != Some(lang.as_str());
            if changed {
                s.current = Some(lang.clone());
                save(&s);
            }
            changed
        };
        if changed {
            log::info!("game names: the client shows {lang}, names known");
            install_current();
            announce(app);
        }
        return Ok(());
    }
    log::info!("game names: reading {lang} (game {version:?})");
    let read = read_language(link, app, in_battle, &lang).await?;
    let read = Lang { game_version: version, keys_mark: mark, ..read };
    {
        let mut s = store().write().unwrap_or_else(|p| p.into_inner());
        s.version = VERSION;
        s.languages.insert(lang.clone(), read);
        s.current = Some(lang);
        save(&s);
    }
    install_current();
    Ok(())
}

/// A text the game really has: not empty, not one of its "no name" marks.
fn real(text: &str) -> bool {
    let t = text.trim();
    !t.is_empty() && !surface().game_names.missing_texts.iter().any(|m| m == t)
}

/// A name the game really wrote: [`real`], and not its baked `format`
/// placeholder (`Skill {id} name`).
fn named(text: &str, format: &str) -> bool {
    real(text) && !crate::learned::is_placeholder(text, format)
}

async fn read_language(
    link: &GameLink,
    app: &tauri::AppHandle,
    in_battle: &crate::BattleFlag,
    lang: &str,
) -> Result<Lang, UiMsg> {
    let keys = wanted_keys();
    let batches = keys.chunks(KEY_BATCH).count() as u32;
    let total = 3 + batches;
    let mut done = 0;
    let step = |done: u32| set_progress(app, Some(Progress { done, total }));
    step(done);
    let l10n = &surface().static_data.localization;
    let link_err = |e: gamelink::LinkError| appconfig::link_msg(&e);
    let mut out = Lang::default();

    wait_out_of_fight(in_battle).await;
    let heroes = link.hero_names().await.map_err(link_err)?;
    for (k, v) in heroes.as_object().into_iter().flatten() {
        let Ok(id) = k.parse::<i64>() else { continue };
        let pick = |field: &str, format: &str| {
            v.get(field)
                .and_then(Value::as_str)
                .filter(|n| named(n, format))
                .map(autopilot::battle::clean_name)
        };
        let name = pick("name", &l10n.placeholder_hero_name);
        let short = pick("short", &l10n.placeholder_hero_short_name);
        if name.is_some() || short.is_some() {
            out.heroes.insert(id, (name, short));
        }
    }
    done += 1;
    step(done);

    wait_out_of_fight(in_battle).await;
    let skills = link.skill_names().await.map_err(link_err)?;
    out.skills = id_texts(&skills, &l10n.placeholder_skill_name);
    done += 1;
    step(done);

    wait_out_of_fight(in_battle).await;
    let texts = link.skill_descriptions("").await.map_err(link_err)?;
    out.skill_texts = id_texts(&texts, &l10n.placeholder_skill_description);
    done += 1;
    step(done);

    for batch in keys.chunks(KEY_BATCH) {
        wait_out_of_fight(in_battle).await;
        let joined = batch.join("\n");
        let v = link
            .fetch_raw("/localize-many", &[("keys", joined.as_str())])
            .await
            .map_err(link_err)?;
        // The player switched the language mid-read: these texts are the
        // new one's, so the read starts over on the next poll.
        if v.get("culture").and_then(Value::as_str) != Some(lang) {
            return Err(UiMsg::new(appconfig::app_messages::GAME_ODD_ANSWER)
                .with("error", "the game language changed during the read"));
        }
        for (k, t) in v.get("texts").and_then(Value::as_object).into_iter().flatten() {
            if let Some(t) = t.as_str().filter(|t| real(t)) {
                out.texts.insert(k.clone(), t.to_string());
            }
        }
        done += 1;
        step(done);
        tokio::time::sleep(BREATH).await;
    }
    out.read_at_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64);
    log::info!(
        "game names {lang}: {} champions, {} skills, {} texts",
        out.heroes.len(),
        out.skills.len(),
        out.texts.len()
    );
    Ok(out)
}

async fn wait_out_of_fight(in_battle: &crate::BattleFlag) {
    while in_battle.0.load(Ordering::Relaxed) {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
    }
}

/// `{"<id>": "text"}` as an id map, the game's placeholders dropped.
fn id_texts(v: &Value, format: &str) -> BTreeMap<i64, String> {
    v.as_object()
        .into_iter()
        .flatten()
        .filter_map(|(k, t)| {
            let id = k.parse::<i64>().ok()?;
            let t = t.as_str().filter(|t| named(t, format))?;
            Some((id, autopilot::battle::clean_name(t)))
        })
        .collect()
}

/// The fingerprint of [`wanted_keys`] a stored language carries. Never 0,
/// so an entry stored before it existed reads again. FNV-1a because the mark
/// is PERSISTED: it must hash the same in every build, which `DefaultHasher`
/// does not promise (a toolchain update would re-read every language).
fn keys_mark() -> u64 {
    appconfig::fnv1a64(wanted_keys().join("\n").as_bytes()).max(1)
}

/// Every keyed text the app lays over its built-in English (SSOT
/// `gameNames`), sorted and without repeats.
fn wanted_keys() -> Vec<String> {
    let gn = &surface().game_names;
    let mut keys: Vec<String> = Vec::new();
    let mut family = |name: &str, ids: &mut dyn Iterator<Item = String>| {
        keys.extend(ids.filter_map(|id| gn.key(name, id)));
    };
    let sets = crate::optimizer_cmd::set_kind_ids();
    for f in ["artifactSet", "artifactSetShort", "artifactSetText"] {
        family(f, &mut sets.iter().map(i64::to_string));
    }
    let relics = crate::optimizer_cmd::relic_ids();
    for f in ["relic", "relicText"] {
        family(f, &mut relics.iter().map(i64::to_string));
    }
    let blessings = crate::optimizer_cmd::blessing_ids();
    for f in ["blessing", "blessingText"] {
        family(f, &mut blessings.iter().map(i64::to_string));
    }
    let b = &surface().battle;
    let mut kinds: Vec<String> = b
        .status_families
        .values()
        .flat_map(|f| {
            let k = f.kind.to_lowercase();
            let tiers = f.tier_names.as_ref().map_or(0, Vec::len);
            std::iter::once(k.clone())
                .chain(f.icon.as_ref().map(|i| i.to_lowercase()))
                .chain((2..=tiers).map(move |n| format!("{k}{n}")))
        })
        .chain(b.status_effects.iter().map(|e| e.icon.to_lowercase()))
        .chain(b.effect_kind_names.keys().map(|k| k.to_lowercase()))
        .collect();
    kinds.sort();
    kinds.dedup();
    family("effectKind", &mut kinds.into_iter());
    family("effectType", &mut b.status_families.keys().map(|f| f.to_lowercase()));
    keys.extend(
        crate::damage::faction_corpus().keys().filter_map(|f| crate::damage::faction_name_key(f)),
    );
    keys.extend(gn.stats.values().cloned());
    keys.extend(gn.labels.values().cloned());
    keys.extend(gn.catalog_words.values().cloned());
    keys.extend(gamelink::place::stage_name_keys());
    keys.extend(resource_name_keys());
    keys.extend(summon_name_keys());
    keys.sort();
    keys.dedup();
    keys
}

/// The resource corpus (docs/reference/data/resource-icons.json), the one
/// the frontend's `src/resourceIcons.ts` reads; `Null` if it does not parse.
fn resource_corpus() -> Value {
    const RESOURCES_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/resource-icons.json"));
    serde_json::from_str(RESOURCES_JSON).unwrap_or(Value::Null)
}

/// The l10n key each resource is named by (`nameKey` in the resource corpus,
/// SSOT `resourceIds.nameKeysMember`).
fn resource_name_keys() -> Vec<String> {
    resource_corpus()
        .get("resources")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(_, r)| r.get("nameKey")?.as_str().map(str::to_string))
        .collect()
}

/// The l10n key each shard kind is named by, by its kind's number (SSOT
/// `shards.nameKey`), and each black-market item, Prism Crystals among them,
/// by its item number (`shards.itemNameKey`). `src/resourceIcons.ts` builds
/// the same keys.
fn summon_name_keys() -> Vec<String> {
    let v = resource_corpus();
    let sh = &surface().shards;
    let numbers = |table: &str| -> Vec<i64> {
        v.get(table)
            .and_then(Value::as_object)
            .into_iter()
            .flatten()
            .filter(|(_, x)| x.get("art").and_then(Value::as_str) != Some("item"))
            .filter_map(|(_, x)| x.get("order")?.as_i64())
            .collect()
    };
    let keyed = |key: &String, ns: Vec<i64>| {
        ns.into_iter().map(|n| gamelink::surface::fill_id(key, n)).collect::<Vec<_>>()
    };
    let mut keys = keyed(&sh.name_key, numbers("shards"));
    keys.extend(keyed(&sh.item_name_key, numbers("items")));
    keys
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The loader takes the live shape and answers anything else with an
    /// empty store rather than a half-read one.
    #[test]
    fn the_loader_reads_version_one_and_refuses_the_unknown() {
        let raw = serde_json::json!({
            "version": 1,
            "current": "xx-XX",
            "languages": { "xx-XX": {
                "gameVersion": "1.0", "readAtMs": 5,
                "heroes": { "10": ["Erster", "Erst"] },
                "skills": { "101": "Stich" },
                "skillTexts": {},
                "texts": { "test:k": "Wort" }
            }}
        });
        let s = Stored::from_value(raw);
        assert_eq!(s.current.as_deref(), Some("xx-XX"));
        let l = &s.languages["xx-XX"];
        assert_eq!(l.heroes[&10], (Some("Erster".into()), Some("Erst".into())));
        assert_eq!(l.skills[&101], "Stich");
        let names = to_names("xx-XX", l);
        assert_eq!(names.texts.get("test:k").map(String::as_str), Some("Wort"));

        let unknown = Stored::from_value(serde_json::json!({ "version": 99, "current": "xx" }));
        assert_eq!(unknown.version, VERSION);
        assert!(unknown.current.is_none() && unknown.languages.is_empty());
    }

    /// The keys cover every family the UI looks up, built from the SSOT's
    /// templates — a set's name, a stat, a stage region, an effect kind.
    #[test]
    fn wanted_keys_cover_the_families() {
        let keys = wanted_keys();
        let gn = &surface().game_names;
        // Every family's ids come from its corpus: a field renamed there
        // must not leave a family silently unread.
        for family in ["artifactSet", "relic", "blessing"] {
            let marker = gn.key(family, "\u{1}").unwrap();
            let (head, tail) = marker.split_once('\u{1}').unwrap();
            let n = keys.iter().filter(|k| k.starts_with(head) && k.ends_with(tail)).count();
            assert!(n > 5, "{family}: {n} keys");
        }
        for k in [
            gn.key("artifactSet", 1).unwrap(),
            gn.key("effectKind", "stun").unwrap(),
            gn.stats["Speed"].clone(),
            gamelink::place::stage_name_keys()[0].clone(),
        ] {
            assert!(keys.contains(&k), "{k} wanted");
        }
        // Every resource is read by its own key: the corpus carries one each.
        let resources = resource_name_keys();
        assert!(resources.len() > 150, "{} resource keys", resources.len());
        assert!(resources.iter().all(|k| keys.contains(k)));
        // A batch is a URL query: no key may carry the batch separator.
        assert!(keys.iter().all(|k| !k.contains('\n')));
    }

    #[test]
    fn missing_marks_and_placeholders_are_no_names() {
        assert!(!real("<N/A>") && !real("  ") && real("Lähmung"));
        assert!(!named("Skill 42 name", "Skill {id} name"));
        assert!(named("Durchbohren", "Skill {id} name"));
    }
}
