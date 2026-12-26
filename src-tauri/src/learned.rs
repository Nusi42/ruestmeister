//! Game data LEARNED from the running client, so a game patch reaches the app
//! without waiting for a release: champions the build does not know, and
//! champions the patch CHANGED — a new skill in a kit, other base stats, a
//! skill's numbers reworked — plus status effects the SSOT's
//! `battle.statusFamilies` does not list yet.
//!
//! The same read-only bridge routes the dump scripts use (`/static-list`,
//! `/skill-types`, `/hero-names`, `/skill-names`, `/skill-descriptions`,
//! `/effect-names`), distilled into the corpora's OWN row shapes
//! (`hero-affinities.json`, `skill-formulas.json`) — a learned row is read by
//! exactly the parsers an embedded one is. Kept in the app data folder, so the
//! next start knows it before the game is even open.
//!
//! NEWEST WINS. A learned row is only ever stored where it DIFFERS from the
//! embedded one, and then it overrides it; a release whose corpora caught up
//! makes the difference — and the stored row — disappear by itself.
//!
//! When it reads, and what it costs (measured live):
//! - every game start, out of a fight: every champion type (~1.5 s, 43 small
//!   pages), compared with the embedded corpus — new champions, new or
//!   swapped kit skills, base stats, affinity, role, aura. A kit skill the app
//!   has never seen is read at once, by id.
//! - once per installed game BUILD (`appconfig::game_build_id`, the launcher's
//!   manifest): the skill records of every champion the account owns or has
//!   met in battle, in small batches that pause during a fight. A skill
//!   record is ~11 ms of the client's main thread, so a few hundred
//!   champions is under a minute, spread out. That is what catches a rework
//!   that changes a skill's numbers and not its kit. The embedded corpus
//!   carries the build it was dumped from (`gameBuild`); while that is the
//!   installed one, there is nothing to re-check.
//!
//! What is NOT learned (the dump scripts still own it): a boss's extra bodies
//! (`forms`) and a portrait drawn under another id (`avatar`) — an overriding
//! row keeps the embedded row's; skill icons (the icon route's live fallback
//! draws a new one while the game runs); and a rework the game ships as
//! server data without a new client build, past what the per-start champion
//! read sees.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{OnceLock, RwLock};

use gamelink::surface::{raw_json, surface};
use gamelink::GameLink;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::session_once::SessionOnce;
use crate::stored_file;

const FILE_NAME: &str = "learned-game-data.json";
/// The file's content, as the log names it.
const WHAT: &str = "learned game data";
/// The stored shape's version. A change to the shape bumps it and adds a
/// migration step to [`Learned::from_value`] — the one loader.
const VERSION: u32 = 1;
/// The SSOT schema path `/static-list` resolves (the plugin reads the model
/// path behind it), not a game string.
const HERO_LIST_KEY: &str = "staticData.heroTypesPath";
/// Records per page of the champion read — the dump script's page.
const HERO_PAGE: usize = 200;
/// Skill records per call of the build re-check: ~0.3 s of the client's main
/// thread each, and a breath between them.
const SKILL_BATCH: usize = 25;
const SKILL_BREATH: std::time::Duration = std::time::Duration::from_millis(500);

/// Everything learned, in the corpora's own row shapes.
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Learned {
    version: u32,
    /// The installed game build whose skills were last re-checked. Unset
    /// until a re-check completes.
    #[serde(default)]
    game_build: Option<String>,
    /// `hero-affinities.json` `heroes[]` rows that differ from the embedded
    /// corpus — new champions and changed ones.
    #[serde(default)]
    heroes: Vec<Value>,
    /// `skill-formulas.json` `skills[]` rows whose mechanics differ from the
    /// embedded corpus — new skills and reworked ones.
    #[serde(default)]
    skills: Vec<Value>,
    /// SSOT `battle.statusFamilies` entries the SSOT lacks, keyed by family.
    #[serde(default)]
    families: BTreeMap<String, Value>,
    /// Champion types met in battle — whose skills a build re-check reads
    /// besides the account's own.
    #[serde(default)]
    seen: BTreeSet<i64>,
}

impl Learned {
    /// THE loader of the stored file: every shape it ever had comes in here,
    /// and only the live shape goes out. Version 1 is the first.
    fn from_value(raw: Value) -> Learned {
        stored_file::decode(raw, VERSION, WHAT).unwrap_or_else(Learned::fresh)
    }

    /// Nothing learned yet, in the live shape.
    fn fresh() -> Learned {
        Learned { version: VERSION, ..Learned::default() }
    }
}

fn store() -> &'static RwLock<Learned> {
    static STORE: OnceLock<RwLock<Learned>> = OnceLock::new();
    STORE.get_or_init(|| RwLock::new(Learned::fresh()))
}

static PATH: OnceLock<PathBuf> = OnceLock::new();
/// Bumped whenever learned data changes; every [`Cached`] rebuilds on it.
static GENERATION: AtomicU64 = AtomicU64::new(0);

/// A value derived from the corpora that rebuilds when learned data changes.
///
/// It hands out `&'static` like the `OnceLock`s it replaces, so a caller
/// holding one across a rebuild keeps a valid (older) copy: the superseded
/// value is leaked, never freed.
// ponytail: one leaked copy per rebuild — a rebuild happens only when a learn
// pass finds something new (a game patch), so the ceiling is one spare corpus
// per patch per run. Swap to Arc-returning accessors if learning ever runs
// repeatedly.
pub(crate) struct Cached<T: 'static>(RwLock<Option<(u64, &'static T)>>);

impl<T: Send + Sync + 'static> Cached<T> {
    pub(crate) const fn new() -> Self {
        Cached(RwLock::new(None))
    }

    pub(crate) fn get(&self, build: impl FnOnce() -> T) -> &'static T {
        let generation = GENERATION.load(Ordering::Acquire);
        if let Some((g, v)) = *self.0.read().unwrap_or_else(|p| p.into_inner()) {
            if g == generation {
                return v;
            }
        }
        let mut slot = self.0.write().unwrap_or_else(|p| p.into_inner());
        if let Some((g, v)) = *slot {
            if g == generation {
                return v;
            }
        }
        let v: &'static T = Box::leak(Box::new(build()));
        *slot = Some((generation, v));
        v
    }
}

/// Reads the stored file from `dir` (the app data folder). Called once at
/// start; a missing or unreadable file is simply nothing learned yet.
pub(crate) fn load(dir: Option<&Path>) {
    let Some(dir) = dir else { return };
    let path = dir.join(FILE_NAME);
    let _ = PATH.set(path.clone());
    let Some(raw) = stored_file::read(&path, WHAT) else { return };
    let learned = Learned::from_value(raw);
    log::info!(
        "learned game data: {} champions, {} skills, {} effects",
        learned.heroes.len(),
        learned.skills.len(),
        learned.families.len()
    );
    *store().write().unwrap_or_else(|p| p.into_inner()) = learned;
    GENERATION.fetch_add(1, Ordering::AcqRel);
}

fn save(learned: &Learned) {
    if let Some(path) = PATH.get() {
        stored_file::save(path, WHAT, learned);
    }
}

fn read_store() -> std::sync::RwLockReadGuard<'static, Learned> {
    store().read().unwrap_or_else(|p| p.into_inner())
}

// ------------------------------- reading -----------------------------------

/// The hero corpus text with every learned row laid over it — what every
/// hero-corpus parser reads instead of the embedded const.
pub(crate) fn heroes_json() -> &'static str {
    static TEXT: Cached<String> = Cached::new();
    TEXT.get(|| {
        let learned = read_store();
        if learned.heroes.is_empty() {
            return crate::damage::HEROES_JSON.to_string();
        }
        let mut doc: Value = serde_json::from_str(crate::damage::HEROES_JSON)
            .expect("docs/reference/data/hero-affinities.json is JSON");
        overlay_rows(&mut doc["heroes"], &learned.heroes);
        doc.to_string()
    })
}

/// Lays `learned` over `rows` by id: a known row takes every field the
/// learned one states (and keeps the ones it does not, like `forms`), an
/// unknown one is added. Kept in id order.
fn overlay_rows(rows: &mut Value, learned: &[Value]) {
    let Some(rows) = rows.as_array_mut() else {
        return;
    };
    let at: HashMap<i64, usize> =
        rows.iter().enumerate().filter_map(|(i, r)| Some((row_id(r)?, i))).collect();
    for l in learned {
        let Some(id) = row_id(l) else { continue };
        match (at.get(&id), l.as_object()) {
            (Some(&i), Some(fields)) => {
                if let Some(row) = rows[i].as_object_mut() {
                    for (k, v) in fields {
                        // A name the live read lacks keeps the embedded one.
                        if !v.is_null() || !row.contains_key(k) {
                            row.insert(k.clone(), v.clone());
                        }
                    }
                }
            }
            _ => rows.push(l.clone()),
        }
    }
    rows.sort_by_key(|r| row_id(r).unwrap_or(i64::MAX));
}

fn row_id(row: &Value) -> Option<i64> {
    row.get("id").and_then(Value::as_i64)
}

/// Lays the learned skills over the corpus: new ones join, reworked ones
/// replace the embedded record.
pub(crate) fn apply_skills(by_id: &mut HashMap<i64, combat::SkillDef>) {
    for s in &read_store().skills {
        match serde_json::from_value::<combat::SkillDef>(s.clone()) {
            Ok(def) => {
                by_id.insert(def.id, def);
            }
            Err(e) => log::warn!("learned skill {:?} unreadable: {e}", row_id(s)),
        }
    }
}

/// Skill id → (hero base id, form, slot) for the learned champions' kits —
/// `scripts/gen-skill-slots.mjs`'s rule for a player champion (plain,
/// metamorph and chimera ids; a hidden helper takes no slot; the highest
/// variant wins). The caller decides where it overrides the generated map.
pub(crate) fn skill_slots() -> &'static HashMap<i64, (i64, i64, i64)> {
    static SLOTS: Cached<HashMap<i64, (i64, i64, i64)>> = Cached::new();
    SLOTS.get(|| {
        // Collected before the corpus is asked: its own build reads the
        // store, and a read nested in a read can deadlock behind a writer.
        let mut heroes: Vec<(i64, Vec<i64>)> = read_store()
            .heroes
            .iter()
            .filter_map(|h| {
                let kit = h.get("kit")?.as_array()?.iter().filter_map(Value::as_i64).collect();
                Some((row_id(h)?, kit))
            })
            .collect();
        heroes.sort_by_key(|(id, _)| *id);
        let corpus = crate::damage::corpus();
        let mut out = HashMap::new();
        for (id, kit) in heroes {
            slots_of(id, &kit, |s| corpus.by_id.get(&s).is_none_or(|d| d.visible), &mut out);
        }
        out
    })
}

fn slots_of(
    hero_id: i64,
    kit: &[i64],
    visible: impl Fn(i64) -> bool,
    out: &mut HashMap<i64, (i64, i64, i64)>,
) {
    let kk = &surface().battle.skill_kit;
    let hero_key = hero_id / kk.hero_id_divisor.max(1);
    let hero_base = kk.base_type(hero_id);
    let own = |n: i64| n / kk.skill_id_divisor.max(1) == hero_key;
    let form_of = |id: i64| -> Option<i64> {
        if own(id) {
            return Some(1);
        }
        let (body, lead) = kk.metamorph_split(id);
        if body == 2 && own(lead) {
            return Some(2);
        }
        let form = id / kk.chimera_form_id_factor.max(1);
        (form >= 1 && own(id % kk.chimera_form_id_factor.max(1))).then_some(form)
    };
    let mut next: BTreeMap<i64, i64> = BTreeMap::new();
    for &id in kit {
        let Some(form) = form_of(id) else { continue };
        if !visible(id) {
            continue;
        }
        let slot = next.entry(form).or_insert(0);
        *slot += 1;
        out.insert(id, (hero_base, form, *slot));
    }
}

/// What the UI merges into its own tables at start (the backend reads the
/// rest through the corpus accessors). The slots are the merged answer
/// (`crate::skill_slots`), so the UI takes them as they come.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LearnedForUi {
    skill_slots: HashMap<String, (i64, i64, i64)>,
    families: BTreeMap<String, Value>,
    affinities: BTreeMap<i64, String>,
}

#[tauri::command]
pub fn learned_game_data() -> LearnedForUi {
    let merged = crate::skill_slots();
    LearnedForUi {
        skill_slots: skill_slots()
            .keys()
            .filter_map(|id| merged.get(id).map(|v| (id.to_string(), *v)))
            .collect(),
        families: read_store().families.clone(),
        affinities: crate::damage::affinity_table(),
    }
}

/// Champion types met in a battle that just ended — a build re-check reads
/// their skills too.
pub(crate) fn saw(type_ids: impl IntoIterator<Item = i64>) {
    let mut learned = store().write().unwrap_or_else(|p| p.into_inner());
    let before = learned.seen.len();
    learned.seen.extend(type_ids.into_iter().filter(|&id| id > 0));
    if learned.seen.len() != before {
        save(&learned);
    }
}

// ------------------------------- learning ----------------------------------

static ONCE: SessionOnce = SessionOnce::new();

/// Starts a learn pass if this game session has not had one and none is
/// running — called by the battle poller while the client is up and NOT in
/// a fight (the reads are main-thread work in the client, and a fight is
/// where a dropped frame costs). `in_battle` is the poller's own flag: the
/// slow part waits on it between batches.
pub(crate) fn maybe_learn(link: &GameLink, in_battle: std::sync::Arc<crate::BattleFlag>) {
    if !ONCE.begin() {
        return;
    }
    let link = link.clone();
    tauri::async_runtime::spawn(async move {
        let learned = learn(&link, &in_battle).await;
        match &learned {
            Ok(n) => log::info!("learned game data: {n} records differ from this build"),
            Err(e) => log::info!("learning game data deferred: {e}"),
        }
        ONCE.end(learned.is_ok());
    });
}

/// The client went away: a patch installs between game sessions, so the next
/// one gets a learn pass of its own.
pub(crate) fn game_gone() {
    ONCE.session_over();
}

/// One learn pass. Returns how many stored rows differ from the build.
async fn learn(link: &GameLink, in_battle: &crate::BattleFlag) -> Result<usize, String> {
    let ssot: Value = serde_json::from_str(raw_json()).map_err(|e| e.to_string())?;
    let f = Fields::new(&ssot)?;
    let embedded_skills: Value =
        serde_json::from_str(crate::damage::CORPUS_JSON).map_err(|e| e.to_string())?;
    let embedded_build = embedded_skills.get("gameBuild").and_then(Value::as_str);
    let build = appconfig::game_build_id();

    let families = learn_families(link).await;

    // Every champion type, compared with the embedded corpus.
    let live = read_heroes(link, &f).await?;
    let embedded = embedded_heroes();
    let heroes: Vec<Value> = live
        .values()
        .filter(|r| row_id(r).is_none_or(|id| embedded.get(&id).is_none_or(|e| !same_hero(r, e))))
        .cloned()
        .collect();

    let embedded_by_id: HashMap<i64, &Value> = embedded_skills
        .get("skills")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|s| Some((row_id(s)?, s)))
        .collect();
    let (stored_build, stored_skills, seen) = {
        let l = read_store();
        (l.game_build.clone(), l.skills.clone(), l.seen.clone())
    };
    let mut skills: BTreeMap<i64, Value> = BTreeMap::new();
    // The embedded corpus IS the installed build's: nothing learned can be
    // newer than it.
    let current = build.is_some() && build.as_deref() == embedded_build;
    if !current {
        skills.extend(stored_skills.into_iter().filter_map(|s| Some((row_id(&s)?, s))));
    }

    // A kit skill nobody has read yet: now, by id — a new champion's whole
    // kit, a new skill in an old one.
    let known = |id: &i64| embedded_by_id.contains_key(id) || skills.contains_key(id);
    let mut fresh: Vec<i64> = heroes
        .iter()
        .filter_map(|h| h.get("kit")?.as_array())
        .flatten()
        .filter_map(Value::as_i64)
        .filter(|id| !known(id))
        .collect();
    fresh.sort_unstable();
    fresh.dedup();
    for row in read_skills(link, &f, &fresh, in_battle).await? {
        if let Some(id) = row_id(&row) {
            skills.insert(id, row);
        }
    }

    // A new build: re-read the skills that matter and keep what changed.
    let recheck = !current && build.is_some() && build != stored_build;
    if recheck {
        let owned = owned_types(link).await;
        let kit_of = |id: &i64| live.get(id).and_then(|h| h.get("kit")?.as_array().cloned());
        let mut ids: Vec<i64> = owned
            .iter()
            .chain(seen.iter())
            .filter_map(kit_of)
            .flatten()
            .filter_map(|v| v.as_i64())
            .filter(|id| !fresh.contains(id))
            .collect();
        ids.sort_unstable();
        ids.dedup();
        log::info!("game build changed: re-checking {} skills", ids.len());
        for row in read_skills(link, &f, &ids, in_battle).await? {
            let Some(id) = row_id(&row) else { continue };
            match embedded_by_id.get(&id) {
                Some(e) if same_skill(&row, e) => {
                    skills.remove(&id);
                }
                _ => {
                    skills.insert(id, row);
                }
            }
        }
    }

    let skills: Vec<Value> = skills.into_values().collect();
    let differ = heroes.len() + skills.len();
    let mut learned = store().write().unwrap_or_else(|p| p.into_inner());
    let changed =
        heroes != learned.heroes || skills != learned.skills || families != learned.families;
    let next_build = if recheck || current { build } else { learned.game_build.clone() };
    let dirty = changed || next_build != learned.game_build;
    learned.version = VERSION;
    learned.heroes = heroes;
    learned.skills = skills;
    learned.families = families;
    learned.game_build = next_build;
    if dirty {
        save(&learned);
    }
    drop(learned);
    if changed {
        GENERATION.fetch_add(1, Ordering::AcqRel);
    }
    Ok(differ)
}

fn embedded_heroes() -> HashMap<i64, Value> {
    #[derive(Deserialize)]
    struct File {
        heroes: Vec<Value>,
    }
    serde_json::from_str::<File>(crate::damage::HEROES_JSON)
        .map(|f| f.heroes.into_iter().filter_map(|h| Some((row_id(&h)?, h))).collect())
        .unwrap_or_default()
}

/// The fields a learned hero row is compared on — what the game states,
/// not the names (those are in the account's language).
const HERO_FIELDS: [&str; 8] =
    ["affinity", "faction", "rarity", "role", "kit", "boss", "stats", "aura"];

fn same_hero(live: &Value, built: &Value) -> bool {
    HERO_FIELDS.iter().all(|k| same(live.get(*k), built.get(*k)))
}

/// A skill's MECHANICS: everything but its name and description, which are
/// in the account's language and would mark every skill changed.
fn same_skill(live: &Value, built: &Value) -> bool {
    let (Some(a), Some(b)) = (live.as_object(), built.as_object()) else {
        return false;
    };
    let keys: BTreeSet<&String> = a.keys().chain(b.keys()).collect();
    keys.into_iter()
        .filter(|k| !matches!(k.as_str(), "name" | "description"))
        .all(|k| same(a.get(k), b.get(k)))
}

/// Deep equality where a missing field is null and numbers compare as
/// numbers (the walker can write `1.0` where the dump wrote `1`).
fn same(a: Option<&Value>, b: Option<&Value>) -> bool {
    match (a.unwrap_or(&Value::Null), b.unwrap_or(&Value::Null)) {
        (Value::Number(x), Value::Number(y)) => {
            let (x, y) = (x.as_f64().unwrap_or(f64::NAN), y.as_f64().unwrap_or(f64::NAN));
            x == y || (x - y).abs() <= 1e-9 * x.abs().max(y.abs())
        }
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| same(Some(p), Some(q)))
        }
        (Value::Object(x), Value::Object(y)) => {
            let keys: BTreeSet<&String> = x.keys().chain(y.keys()).collect();
            keys.into_iter().all(|k| same(x.get(k), y.get(k)))
        }
        (x, y) => x == y,
    }
}

/// Every champion type, distilled, by id.
async fn read_heroes(link: &GameLink, f: &Fields) -> Result<HashMap<i64, Value>, String> {
    let names = link.hero_names().await.unwrap_or(Value::Null);
    let fields = f.hero_whitelist();
    let mut out = HashMap::new();
    let mut total = usize::MAX;
    let mut from = 0;
    while from < total {
        let (start, count) = (from.to_string(), HERO_PAGE.to_string());
        let page = link
            .fetch_raw(
                "/static-list",
                &[("key", HERO_LIST_KEY), ("fields", &fields), ("from", &start), ("count", &count)],
            )
            .await
            .map_err(|e| e.to_string())?;
        if let Some(err) = page.get("error") {
            return Err(err.to_string());
        }
        total = page.get("total").and_then(Value::as_u64).ok_or("no hero-type count")? as usize;
        for row in page.get("items").and_then(Value::as_array).into_iter().flatten() {
            if let Some(h) = distill_hero(row, &names, f) {
                out.insert(row_id(&h).unwrap_or_default(), h);
            }
        }
        from += HERO_PAGE;
    }
    if out.is_empty() {
        return Err("the game listed no champion types".into());
    }
    Ok(out)
}

/// The skills `ids` names, distilled — in batches, pausing while a fight is on.
async fn read_skills(
    link: &GameLink,
    f: &Fields,
    ids: &[i64],
    in_battle: &crate::BattleFlag,
) -> Result<Vec<Value>, String> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let names = link.skill_names().await.unwrap_or(Value::Null);
    let mut out = Vec::with_capacity(ids.len());
    for batch in ids.chunks(SKILL_BATCH) {
        while in_battle.0.load(Ordering::Relaxed) {
            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        }
        let ids = join_ids(batch);
        let page = link.skill_types(&[("ids", &ids)]).await.map_err(|e| e.to_string())?;
        let descs = link.skill_descriptions(&ids).await.unwrap_or(Value::Null);
        out.extend(
            page.get("items")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|r| distill_skill(r, &names, &descs, f)),
        );
        if ids.len() > 1 {
            tokio::time::sleep(SKILL_BREATH).await;
        }
    }
    Ok(out)
}

/// The champion types the account owns (the roster's own read).
async fn owned_types(link: &GameLink) -> BTreeSet<i64> {
    let Ok(raw) = link.champions_raw().await else {
        return BTreeSet::new();
    };
    raw.get("champions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|c| c.get("typeId").and_then(Value::as_i64))
        .filter(|&id| id > 0)
        .collect()
}

/// Status families `/effect-names` reports that the SSOT does not list. The
/// whole learned set is answered each time, so one the SSOT later adopts
/// falls away.
async fn learn_families(link: &GameLink) -> BTreeMap<String, Value> {
    let Ok(map) = link.effect_names().await else {
        return read_store().families.clone();
    };
    let b = &surface().battle;
    let cats = &b.effect_categories;
    let mut out: BTreeMap<String, (String, String, Vec<i64>)> = BTreeMap::new();
    for (id, v) in map.as_object().into_iter().flatten() {
        let Ok(id) = id.parse::<i64>() else { continue };
        let category = match v.get("category").and_then(Value::as_str) {
            Some(c) if c == cats.buff => "buff",
            Some(c) if c == cats.debuff => "debuff",
            Some(c) if c == cats.neutral => "neutral",
            _ => continue,
        };
        // A family that reads as a bare number is an unresolved enum.
        let Some(family) = v
            .get("family")
            .and_then(Value::as_str)
            .filter(|f| !f.is_empty() && f.parse::<i64>().is_err())
        else {
            continue;
        };
        if b.status_families.contains_key(family) {
            continue;
        }
        let kind = v.get("name").and_then(Value::as_str).unwrap_or(family);
        let e = out
            .entry(family.to_string())
            .or_insert_with(|| (kind.to_string(), category.to_string(), Vec::new()));
        e.2.push(id);
    }
    out.into_iter()
        .map(|(family, (kind, category, mut ids))| {
            ids.sort_unstable();
            (family, json!({ "kind": kind, "category": category, "ids": ids }))
        })
        .collect()
}
fn join_ids(ids: &[i64]) -> String {
    ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",")
}

// ------------------------------- distilling --------------------------------
//
// Ports of `scripts/dump-heroes.mjs` and `scripts/dump-skills.mjs`, field
// names from the SSOT. The scripts stay the reference: a field they gain is
// a field this gains.

/// The SSOT field names a distill reads, resolved once per pass.
struct Fields {
    id: String,
    hero: Value,
    skill: Value,
    effect: Value,
    effect_kind: String,
    effect_category: String,
}

impl Fields {
    fn new(ssot: &Value) -> Result<Fields, String> {
        let sd = &ssot["staticData"];
        let s = |v: &Value| v.as_str().map(str::to_string).ok_or("SSOT field missing");
        Ok(Fields {
            id: s(&sd["idField"])?,
            hero: sd["heroType"].clone(),
            skill: sd["skillType"].clone(),
            effect: sd["skillType"]["effect"].clone(),
            effect_kind: s(&sd["effectKindField"])?,
            effect_category: s(&sd["effectCategoryField"])?,
        })
    }

    fn h(&self, key: &str) -> &str {
        self.hero[key].as_str().unwrap_or_default()
    }
    fn s(&self, key: &str) -> &str {
        self.skill[key].as_str().unwrap_or_default()
    }
    fn e(&self, key: &str) -> &str {
        self.effect[key].as_str().unwrap_or_default()
    }

    /// `dump-heroes.mjs`'s whitelist minus the extra-forms array — a blind
    /// HeroType dump hard-crashes the client, so only proven fields.
    fn hero_whitelist(&self) -> String {
        [
            self.id.as_str(),
            self.h("elementField"),
            self.h("factionField"),
            self.h("rarityField"),
            self.h("roleField"),
            self.h("nameField"),
            self.h("skillIdsField"),
            self.h("baseStatsField"),
            self.h("bossDataField"),
            self.h("leaderSkillsField"),
        ]
        .join(",")
    }
}

/// Value at a dotted path of a dumped record (`Name.DefaultValue`).
fn at<'a>(v: &'a Value, dotted: &str) -> Option<&'a Value> {
    dotted.split('.').try_fold(v, |o, k| o.get(k))
}

fn str_or_null(v: Option<&Value>) -> Value {
    v.and_then(Value::as_str).map_or(Value::Null, |s| Value::String(s.to_string()))
}

/// `text` is the game's baked placeholder `format` (`Hero {id} name`) for
/// some id — what it shows where a name was never written.
pub(crate) fn is_placeholder(text: &str, format: &str) -> bool {
    let Some((head, tail)) = format.split_once("{id}") else { return text == format };
    text.trim()
        .strip_prefix(head)
        .and_then(|r| r.strip_suffix(tail))
        .is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
}

fn real_name(v: Option<&Value>, format: &str) -> Value {
    match v.and_then(Value::as_str) {
        Some(n) if !n.trim().is_empty() && !is_placeholder(n, format) => {
            Value::String(n.to_string())
        }
        _ => Value::Null,
    }
}

fn distill_hero(r: &Value, names: &Value, f: &Fields) -> Option<Value> {
    let id = r.get(&f.id)?.as_i64()?;
    let l10n = &surface().static_data.localization;
    let loc = names.get(id.to_string());
    let name = match real_name(loc.and_then(|l| l.get("name")), &l10n.placeholder_hero_name) {
        Value::Null => real_name(at(r, f.h("nameKeyPath")), &l10n.placeholder_hero_name),
        n => n,
    };
    let short = real_name(loc.and_then(|l| l.get("short")), &l10n.placeholder_hero_short_name);
    let roles = &surface().battle.stat_roles;
    let stats = r.get(f.h("baseStatsField")).filter(|b| b.is_object()).map(|base| {
        json!({
            "hp": base.get(&roles.max_hp), "atk": base.get(&roles.attack),
            "def": base.get(&roles.defence), "spd": base.get(&roles.speed),
            "res": base.get(&roles.resistance), "acc": base.get(&roles.accuracy),
            "critRate": base.get(&roles.crit_chance), "critDmg": base.get(&roles.crit_damage),
        })
    });
    let ls = &f.hero["leaderSkill"];
    let lf = |k: &str| ls[k].as_str().unwrap_or_default().to_string();
    let aura: Vec<Value> = r
        .get(f.h("leaderSkillsField"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|s| s.get(lf("statField")).is_some_and(|v| !v.is_null()))
        .map(|s| {
            json!({
                "stat": s[lf("statField")],
                "absolute": s.get(lf("absoluteField")).and_then(Value::as_bool) == Some(true),
                "amount": s.get(lf("amountField")).cloned().unwrap_or(json!(0)),
                "area": s.get(lf("areaField")).cloned().unwrap_or(Value::Null),
                "element": s.get(lf("elementField")).cloned().unwrap_or(Value::Null),
                "faction": s.get(lf("factionField")).cloned().unwrap_or(Value::Null),
            })
        })
        .collect();
    let kit = r.get(f.h("skillIdsField")).filter(|k| k.is_array()).cloned().unwrap_or(Value::Null);
    let mut row = json!({
        "id": id,
        "name": name,
        "shortName": short,
        "affinity": str_or_null(r.get(f.h("elementField"))),
        "faction": str_or_null(r.get(f.h("factionField"))),
        "rarity": str_or_null(r.get(f.h("rarityField"))),
        "role": str_or_null(r.get(f.h("roleField"))),
        "kit": kit,
        "boss": r.get(f.h("bossDataField")).is_some_and(|b| !b.is_null()),
        "stats": stats.unwrap_or(Value::Null),
    });
    if !aura.is_empty() {
        row["aura"] = Value::Array(aura);
    }
    Some(row)
}

/// Drops nulls, `__type` markers and delegate wrappers, as the script does.
fn clean(v: &Value) -> Option<Value> {
    match v {
        Value::Null => None,
        Value::Array(items) => {
            let items: Vec<Value> = items.iter().filter_map(clean).collect();
            (!items.is_empty()).then_some(Value::Array(items))
        }
        Value::Object(map) => {
            let ty = map.get("__type").and_then(Value::as_str).unwrap_or_default();
            if ty.starts_with("Func") || ty.starts_with("Action") {
                return None;
            }
            let out: serde_json::Map<String, Value> = map
                .iter()
                .filter(|(k, _)| k.as_str() != "__type")
                .filter_map(|(k, v)| clean(v).map(|c| (k.clone(), c)))
                .collect();
            (!out.is_empty()).then_some(Value::Object(out))
        }
        other => Some(other.clone()),
    }
}

fn distill_skill(rec: &Value, names: &Value, descs: &Value, f: &Fields) -> Option<Value> {
    let id = rec.get(&f.id)?.as_i64()?;
    let field = |k: &str| rec.get(f.s(k)).cloned().unwrap_or(Value::Null);
    let suffix = f.s("paramsSuffix");
    let (target_params, relation, value_range) =
        (f.e("targetParamsField"), f.e("relationField"), f.e("valueRangeField"));
    let effects: Vec<Value> = rec
        .get(f.s("effectsField"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|e| e.is_object())
        .map(|e| {
            let mut params = serde_json::Map::new();
            for (k, v) in e.as_object().into_iter().flatten() {
                let is_params = k.ends_with(suffix) && k != target_params;
                if is_params || k == relation || k == value_range {
                    if let Some(c) = clean(v) {
                        params.insert(k.clone(), c);
                    }
                }
            }
            // Present but outside (0, 1] is -1: "present, unknown" (the script's guard).
            let chance = match e.get(f.e("chanceField")).and_then(Value::as_f64) {
                None => Value::Null,
                Some(c) if c > 0.0 && c <= 1.0 => json!(c),
                Some(_) => json!(-1),
            };
            let get = |k: &str| e.get(k).cloned().unwrap_or(Value::Null);
            let mut out = json!({
                "id": get(&f.id),
                "kind": get(&f.effect_kind),
                "category": get(&f.effect_category),
                "group": get(f.e("groupField")),
                "condition": get(f.e("conditionField")),
                "chance": chance,
                "count": e.get(f.e("countField")).cloned().filter(|v| !v.is_null()).unwrap_or(json!(1)),
                "stack": e.get(f.e("stackCountField")).cloned().filter(|v| !v.is_null()).unwrap_or(json!(1)),
                "mult": get(f.e("multiplierField")),
                "targetType": e.get(target_params).and_then(|t| t.get(f.e("targetTypeField"))).cloned().unwrap_or(Value::Null),
                "target": e.get(target_params).and_then(clean).unwrap_or(Value::Null),
            });
            if !params.is_empty() {
                out["params"] = Value::Object(params);
            }
            out
        })
        .collect();
    let books: Vec<Value> = rec
        .get(f.s("levelBonusesField"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|b| b.is_object())
        .map(|b| {
            let ty = b.get(f.s("bonusTypeField")).cloned().unwrap_or(Value::Null);
            json!({
                "type": ty,
                "damage": ty.as_str() == Some(f.s("damageBonusType")),
                "value": b.get(f.s("bonusValueField")).cloned().filter(|v| !v.is_null()).unwrap_or(json!(0)),
            })
        })
        .collect();
    let key = id.to_string();
    let text = |m: &Value, path: &str| {
        m.get(&key)
            .cloned()
            .filter(|v| v.is_string())
            .or_else(|| at(rec, f.s(path)).cloned())
            .unwrap_or(Value::Null)
    };
    let group = field("groupField");
    let visibility = field("visibilityField");
    Some(json!({
        "id": id,
        "name": text(names, "nameKeyPath"),
        "description": text(descs, "descriptionKeyPath"),
        "active": group.as_str() == Some(f.s("activeGroup")),
        "visible": visibility.is_null() || visibility.as_str() == Some(f.s("visibleValue")),
        "group": group,
        "targets": field("targetsField"),
        "cooldown": rec.get(f.s("cooldownField")).cloned().filter(|v| !v.is_null()).unwrap_or(json!(0)),
        "maxLevel": rec.get(f.s("maxLevelField")).cloned().filter(|v| !v.is_null()).unwrap_or(json!(0)),
        "books": books,
        "effects": effects,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fields() -> Fields {
        Fields::new(&serde_json::from_str(raw_json()).unwrap()).unwrap()
    }

    /// The stored file's one loader: the live version reads back as written,
    /// an unknown one starts empty rather than half-reading.
    #[test]
    fn the_loader_reads_version_one_and_refuses_others() {
        let v1 =
            json!({ "version": 1, "gameBuild": "b", "heroes": [{ "id": 99990 }], "seen": [5] });
        let l = Learned::from_value(v1);
        assert_eq!((l.game_build.as_deref(), l.heroes.len(), l.seen.len()), (Some("b"), 1, 1));
        let later = Learned::from_value(json!({ "version": 99, "heroes": [{ "id": 1 }] }));
        assert!(later.heroes.is_empty());
        // Saved as it stands, it must read back as the live version.
        assert_eq!(later.version, VERSION);
    }

    /// Newest wins: a learned row overrides the embedded one field by field,
    /// keeps what it does not state (forms, avatar) and a name it lacks, and
    /// a new row joins in id order.
    #[test]
    fn a_learned_row_overrides_and_keeps_what_it_does_not_state() {
        let mut rows = json!([
            { "id": 10, "name": "built", "kit": [1, 2], "forms": [{ "x": 1 }] },
            { "id": 30 }
        ]);
        overlay_rows(
            &mut rows,
            &[json!({ "id": 10, "name": null, "kit": [1, 2, 3] }), json!({ "id": 20 })],
        );
        let ids: Vec<i64> = rows.as_array().unwrap().iter().filter_map(row_id).collect();
        assert_eq!(ids, [10, 20, 30]);
        assert_eq!(rows[0]["kit"], json!([1, 2, 3]));
        assert_eq!(
            (rows[0]["name"].as_str(), rows[0]["forms"][0]["x"].as_i64()),
            (Some("built"), Some(1))
        );
    }

    /// A champion counts as changed on what the game states, never on the
    /// name's language; numbers compare as numbers.
    #[test]
    fn a_hero_changes_on_its_kit_and_stats_not_its_name() {
        let built = json!({ "id": 1, "name": "Archer", "kit": [11, 12], "stats": { "atk": 70 } });
        let renamed =
            json!({ "id": 1, "name": "Bogenschützin", "kit": [11, 12], "stats": { "atk": 70.0 } });
        assert!(same_hero(&renamed, &built));
        let new_skill = json!({ "id": 1, "kit": [11, 12, 13], "stats": { "atk": 70 } });
        assert!(!same_hero(&new_skill, &built));
    }

    /// A skill counts as reworked on its mechanics, never on its text.
    #[test]
    fn a_skill_changes_on_its_mechanics_not_its_text() {
        let built = json!({ "id": 5, "name": "Pierce", "cooldown": 0, "effects": [{ "mult": "3.7*ATK", "count": 1 }] });
        let translated = json!({ "id": 5, "name": "Durchbohren", "cooldown": 0, "effects": [{ "mult": "3.7*ATK", "count": 1.0 }] });
        assert!(same_skill(&translated, &built));
        let buffed = json!({ "id": 5, "name": "Pierce", "cooldown": 0, "effects": [{ "mult": "4*ATK", "count": 1 }] });
        assert!(!same_skill(&buffed, &built));
    }

    /// A dumped hero record distills to a row the app's own hero parser
    /// reads — names from the localized map, a baked placeholder dropped.
    #[test]
    fn a_hero_record_distills_to_a_corpus_row() {
        let f = fields();
        let roles = &surface().battle.stat_roles;
        let mut base = serde_json::Map::new();
        for r in [&roles.max_hp, &roles.attack, &roles.defence, &roles.speed] {
            base.insert(r.clone(), json!(100));
        }
        for r in [&roles.resistance, &roles.accuracy, &roles.crit_chance, &roles.crit_damage] {
            base.insert(r.clone(), json!(10));
        }
        let mut rec = serde_json::Map::new();
        rec.insert(f.id.clone(), json!(99990));
        rec.insert(f.h("elementField").into(), json!("Force"));
        rec.insert(f.h("skillIdsField").into(), json!([9999001, 9999002]));
        rec.insert(f.h("baseStatsField").into(), Value::Object(base));
        let short =
            surface().static_data.localization.placeholder_hero_short_name.replace("{id}", "99990");
        let names = json!({ "99990": { "name": "Newcomer", "short": short } });
        let row = distill_hero(&Value::Object(rec), &names, &f).unwrap();
        assert_eq!((row["name"].as_str(), row["shortName"].is_null()), (Some("Newcomer"), true));
        let parsed: crate::damage::HeroRow = serde_json::from_value(row).unwrap();
        assert_eq!(
            (parsed.affinity.as_deref(), parsed.kit.map(|k| k.len())),
            (Some("Force"), Some(2))
        );
        assert_eq!(parsed.stats.map(|s| s.atk), Some(100.0));
    }

    /// A dumped skill record distills to what the damage engine parses.
    #[test]
    fn a_skill_record_distills_to_a_skill_def() {
        let f = fields();
        let mut eff = serde_json::Map::new();
        eff.insert(f.id.clone(), json!(1));
        eff.insert(f.effect_kind.clone(), json!(surface().battle.formula.damage_kind));
        eff.insert(f.e("multiplierField").into(), json!("3*ATK"));
        eff.insert(f.e("chanceField").into(), json!(5));
        let mut rec = serde_json::Map::new();
        rec.insert(f.id.clone(), json!(9999001));
        rec.insert(f.s("effectsField").into(), json!([Value::Object(eff)]));
        rec.insert(f.s("groupField").into(), json!(f.s("activeGroup")));
        let names = json!({ "9999001": "Opening Strike" });
        let row = distill_skill(&Value::Object(rec), &names, &Value::Null, &f).unwrap();
        assert_eq!(row["effects"][0]["chance"], -1);
        let def: combat::SkillDef = serde_json::from_value(row).unwrap();
        assert_eq!(
            (def.name.as_deref(), def.active, def.visible),
            (Some("Opening Strike"), true, true)
        );
        assert_eq!(def.effects.len(), 1);
    }

    /// The slot rule, against the script's own pinned cases.
    #[test]
    fn slots_follow_the_kit_scripts_rule() {
        let mut out = HashMap::new();
        slots_of(1250, &[12501, 12502, 12503], |_| true, &mut out);
        assert_eq!(out.get(&12502), Some(&(1250, 1, 2)));
        slots_of(8630, &[86301, 886301], |_| true, &mut out);
        assert_eq!(out.get(&886301), Some(&(8630, 2, 1)));
        slots_of(26690, &[1266901, 3266906], |_| true, &mut out);
        assert_eq!(out.get(&3266906), Some(&(26690, 3, 1)));
        // A hidden helper takes no slot.
        slots_of(4000, &[40001, 40002, 40003], |id| id != 40002, &mut out);
        assert_eq!(out.get(&40003), Some(&(4000, 1, 2)));
    }

    #[test]
    fn placeholders_are_told_from_names() {
        let format = &surface().static_data.localization.placeholder_hero_name;
        assert!(is_placeholder(&format.replace("{id}", "123"), format));
        assert!(!is_placeholder(&format.replace("{id}", "of Ages"), format));
    }
}
