//! The account's champion roster for pickers (teams, plans): the bridge's
//! `/champions` rows joined with the localized hero-name map and the embedded
//! hero corpus (name/affinity/faction/rarity by base type id). Sorted by the
//! frontend with the in-game roster comparator (SSOT
//! `staticData.heroType.rarityOrder` / `affinityRosterOrder`).

use gamelink::surface::surface;
use gamelink::GameLink;
use serde::Serialize;
use serde_json::Value;
use tauri::State;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RosterChamp {
    /// Champion INSTANCE id (unique per copy).
    pub id: i64,
    pub type_id: i64,
    /// Variant-0 base id (icon key; same across ascension variants).
    pub base_id: i64,
    pub name: Option<String>,
    pub short_name: Option<String>,
    pub affinity: Option<String>,
    pub faction: Option<String>,
    /// Rarity NAME ("Epic"); order = SSOT `heroType.rarityOrder`.
    pub rarity: Option<String>,
    /// Role NAME ("Attack"); order = SSOT `heroType.roleOrder`.
    pub role: Option<String>,
    /// Ascension level 0–6 (type id − base id).
    pub ascension: i64,
    /// Star grade (in-game "Rang", 1–6).
    pub grade: i64,
    pub level: i64,
    pub empower: i64,
    /// Blessing / awakening grade 0–6 (`doubleAscend.grade`).
    pub blessing_grade: i64,
    /// In-game marker/tag id (0 = none, also from an older bridge).
    pub marker: i64,
    /// In the Vault. Mutually exclusive with `in_reserve`; neither = the
    /// active collection.
    pub in_storage: bool,
    /// In the reserve vault (the engine's "Bathhouse") — its own slot pool,
    /// and on a real account by far the biggest of the three groups.
    pub in_reserve: bool,
    pub locked: bool,
    /// XP gathered inside the current level (SSOT `leveling.heroExperienceField`).
    pub xp: i64,
    /// She has learned a mastery.
    pub masteries: bool,
    /// A skill of hers is booked past level 1.
    pub booked_skills: bool,
}

/// The row's learned masteries, as "has any".
pub(crate) fn has_masteries(row: &Value) -> bool {
    row.get("masteries").and_then(Value::as_array).is_some_and(|a| !a.is_empty())
}

/// The row's skills, as "any booked past level 1".
pub(crate) fn has_booked_skills(row: &Value) -> bool {
    row.get("skills")
        .and_then(Value::as_array)
        .is_some_and(|a| a.iter().any(|s| int(s, "level") > 1))
}

/// The piece ids a roster row wears (`artifacts: {slot: id}`); an empty slot
/// (0) holds none.
pub(crate) fn worn_ids(row: &Value) -> impl Iterator<Item = i64> + '_ {
    row.get("artifacts")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(_, id)| id.as_i64().filter(|n| *n > 0))
}

pub(crate) fn int(v: &Value, key: &str) -> i64 {
    v.get(key).and_then(Value::as_i64).unwrap_or(0)
}

pub(crate) fn boolean(v: &Value, key: &str) -> bool {
    v.get(key).and_then(Value::as_bool).unwrap_or(false)
}

/// The corpus join both the roster and the creator's champion rows make:
/// localized names from the game when the bridge offers them (cached after
/// the first read, and absent with the game closed — the corpus then names
/// everyone it knows), everything else from the embedded hero corpus.
struct HeroLookup {
    names: std::collections::HashMap<i64, (Option<String>, Option<String>)>,
    corpus: std::collections::HashMap<i64, &'static crate::damage::HeroRow>,
}

/// One champion type resolved through [`HeroLookup`].
struct ResolvedHero {
    base_id: i64,
    hero: Option<&'static crate::damage::HeroRow>,
    /// Localized name first (the corpus is a dump of one locale), the corpus
    /// when the map misses (or the bridge is old).
    name: Option<String>,
    short_name: Option<String>,
}

impl HeroLookup {
    async fn load(link: &GameLink) -> Self {
        // The stored names of the client's language first (`game_names.rs`):
        // no bridge read at all. The live map stands in until they exist.
        let stored = gamelink::names::active().filter(|n| !n.heroes.is_empty());
        Self {
            names: match stored {
                Some(n) => n.heroes.iter().map(|(k, v)| (*k, v.clone())).collect(),
                None => autopilot::battle::localized_hero_names(link).await,
            },
            corpus: crate::damage::hero_rows().iter().map(|h| (h.id, h)).collect(),
        }
    }

    fn resolve(&self, type_id: i64) -> ResolvedHero {
        let base_id = surface().battle.skill_kit.base_type(type_id);
        let hero = self.corpus.get(&type_id).or_else(|| self.corpus.get(&base_id)).copied();
        let (loc_name, loc_short) = self
            .names
            .get(&type_id)
            .or_else(|| self.names.get(&base_id))
            .cloned()
            .unwrap_or((None, None));
        ResolvedHero {
            base_id,
            hero,
            name: loc_name.or_else(|| hero.and_then(|h| h.name.clone())),
            short_name: loc_short.or_else(|| hero.and_then(|h| h.short_name.clone())),
        }
    }
}

/// The full roster. One bridge round trip for the champions plus the (cached)
/// localized name map; the corpus join is local.
#[tauri::command]
pub async fn roster(link: State<'_, GameLink>) -> Result<Vec<RosterChamp>, String> {
    let raw = link.champions_raw().await.map_err(appconfig::link_rejection)?;
    let lookup = HeroLookup::load(&link).await;

    let rows = raw
        .get("champions")
        .and_then(Value::as_array)
        .ok_or_else(|| appconfig::internal("champions payload has no rows"))?;

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let type_id = int(row, "typeId");
        if type_id == 0 {
            continue;
        }
        let ResolvedHero { base_id, hero, name, short_name } = lookup.resolve(type_id);
        out.push(RosterChamp {
            id: int(row, "id"),
            type_id,
            base_id,
            name,
            short_name,
            affinity: hero.and_then(|h| h.affinity.clone()),
            faction: hero.and_then(|h| h.faction.clone()),
            rarity: hero.and_then(|h| h.rarity.clone()),
            role: hero.and_then(|h| h.role.clone()),
            ascension: type_id - base_id,
            grade: int(row, "grade"),
            level: int(row, "level"),
            empower: int(row, "empower"),
            blessing_grade: row.get("doubleAscend").map(|d| int(d, "grade")).unwrap_or(0),
            marker: int(row, "marker"),
            in_storage: boolean(row, "inStorage"),
            in_reserve: boolean(row, "inReserve"),
            locked: boolean(row, "locked"),
            xp: int(row, "xp"),
            masteries: has_masteries(row),
            booked_skills: has_booked_skills(row),
        });
    }
    Ok(out)
}

/// Adds to each raw champion row what the SellfileCreator's importer reads
/// but the bridge's row does not carry: `Name`, `Rarity` (1..6), `Affinity`
/// (the game's element numbers, which SFC's `Affinity` column shares) and `RVault` (the reserve vault — SFC aliases `inStorage`
/// to its `Vault` column but knows no alias for `inReserve`).
///
/// Without the name the creator lists every champion as a bare id.
/// The rows stay the raw wire shape otherwise — the keys
/// are ADDED under SFC's canonical column names, which its parser resolves
/// case-insensitively ahead of any alias.
///
/// The same corpus join `roster` makes (`HeroLookup`). A champion the corpus
/// does not know keeps the bridge's own `rarity` number, which is the same
/// `rarityOrder` vocabulary.
pub async fn enrich_for_sfc(link: &GameLink, mut rows: Vec<Value>) -> Vec<Value> {
    let lookup = HeroLookup::load(link).await;
    let rarity_order = &surface().static_data.hero_type.rarity_order;
    let elements = &surface().stat_oracle.elements;

    for row in rows.iter_mut() {
        let ResolvedHero { hero, name, .. } = lookup.resolve(int(row, "typeId"));
        let rarity = hero
            .and_then(|h| h.rarity.as_deref())
            .and_then(|r| rarity_order.iter().position(|o| o == r))
            .map(|i| i as i64 + 1)
            .unwrap_or_else(|| int(row, "rarity"));
        let affinity =
            hero.and_then(|h| h.affinity.as_deref()).and_then(|a| elements.get(a).copied());
        let in_reserve = boolean(row, "inReserve");

        let Some(obj) = row.as_object_mut() else { continue };
        if let Some(name) = name {
            obj.insert("Name".into(), Value::String(name));
        }
        if (1..=rarity_order.len() as i64).contains(&rarity) {
            obj.insert("Rarity".into(), Value::from(rarity));
        }
        if let Some(code) = affinity {
            obj.insert("Affinity".into(), Value::from(code));
        }
        obj.insert("RVault".into(), Value::from(if in_reserve { 1 } else { 0 }));
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A bridge nobody answers on: the localized-name read fails at once and
    /// the embedded corpus names everyone — which is also the game-closed path.
    fn dead_link() -> GameLink {
        GameLink::with_timeout("http://127.0.0.1:9", std::time::Duration::from_millis(200))
    }

    // The creator reads `Name`, `Rarity`, `Affinity` and `RVault` off a
    // champion row — none of which the bridge's row carries. Pinned against
    // Vergis (type 10: Epic, Spirit) from the embedded corpus; an ascended
    // variant (type 13) resolves through the base id like `roster` does.
    #[tokio::test]
    async fn the_creator_gets_names_rarity_affinity_and_the_reserve_flag() {
        let rows = enrich_for_sfc(
            &dead_link(),
            vec![
                json!({ "id": 1, "typeId": 13, "rarity": 4, "inStorage": false, "inReserve": true }),
                json!({ "id": 2, "typeId": 10, "rarity": 4, "inReserve": false }),
            ],
        )
        .await;
        assert_eq!(rows[0]["Name"], json!("Vergis"));
        // Rarity code = position in the SSOT order + 1: Epic is the 4th.
        assert_eq!(rows[0]["Rarity"], json!(4));
        // SFC's own affinity codes: Spirit = 3.
        assert_eq!(rows[0]["Affinity"], json!(3));
        assert_eq!(rows[0]["RVault"], json!(1));
        assert_eq!(rows[1]["RVault"], json!(0));
        // The raw wire fields stay where they were — SFC still reads them.
        assert_eq!(rows[0]["typeId"], json!(13));
        assert_eq!(rows[0]["inReserve"], json!(true));
    }

    // An unknown type (a champion newer than the corpus) keeps the bridge's
    // own rarity number and simply goes unnamed — never a wrong name.
    #[tokio::test]
    async fn an_unknown_type_keeps_the_bridge_rarity_and_no_name() {
        let rows = enrich_for_sfc(
            &dead_link(),
            vec![json!({ "id": 3, "typeId": 9_999_990, "rarity": 5 })],
        )
        .await;
        assert!(rows[0].get("Name").is_none());
        assert_eq!(rows[0]["Rarity"], json!(5));
        assert!(rows[0].get("Affinity").is_none());
        assert_eq!(rows[0]["RVault"], json!(0));
    }
}
