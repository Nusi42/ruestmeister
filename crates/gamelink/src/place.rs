//! WHERE a fight is — the Rust twin of `src/fightPlace.ts`.
//!
//! [`FightPlace`] is the one type every place is spelled in: a team's Where
//! (`Team.battle.place`), a champion's scenario, a named enemy in the config,
//! the archive seed. The runner opens it, the config stores it, and the
//! store's migrations build it from what older documents recorded — which is
//! why the corpus lookups live here, beside the type, rather than in the
//! store: a migration is a frozen record of two spellings and needs the
//! stage corpus to turn a bare stage id into a place with a driver.
//!
//! The corpus is `docs/reference/data/stages.json`, embedded at build like the
//! surface (see `shared/embedded-manifests.json`). Only the part a place
//! needs is read: regions (key, id, area, ladders) and the clan-boss tiers.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::OnceLock;

use crate::surface::surface;

/// The stage corpus, annotations stripped (`crates/gamelink/build.rs`).
const STAGES_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/stages.json"));

/// Where a team fights. Mirrors the TS `FightPlace` union (`src/api.ts`):
/// tagged on `t`, each variant carrying only its own fight's detail, and —
/// for every placed variant — the game's own stage id beside its readable
/// handles (B0(a)). No `serde(default)` here on purpose:
/// the loader (a migration) is what turns an older shape into this one, and
/// past it the shape is trusted (docs/stored-data.md, "Legacy is resolved where data
/// is READ").
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum FightPlace {
    Arena {
        /// Only attempt opponents whose def-team power is at or below this.
        max_team_power: Option<i64>,
    },
    Arena3x3,
    LiveArena,
    Dungeon {
        /// Region key from the SSOT (`navigation.dungeonRegions`), e.g. "dragon".
        region: String,
        /// The corpus ladder key ("Normal", "Hard", …).
        difficulty: String,
        /// 1-based rung on that ladder.
        stage: i64,
        #[serde(rename = "stageId")]
        stage_id: Option<i64>,
    },
    ClanBoss {
        /// Boss key from the SSOT (`clanBoss.bosses`), e.g. "demonLord".
        boss: String,
        /// The tier's `DifficultyId` name, the SSOT's key for it
        /// (`clanBoss.bosses[].difficulties`) — only meaningful beside its
        /// boss: the Hydra ladder starts at Normal and the three enums number
        /// their tiers differently.
        difficulty: String,
        #[serde(rename = "stageId")]
        stage_id: Option<i64>,
    },
    DoomTower {
        difficulty: String,
        floor: i64,
        #[serde(rename = "stageId")]
        stage_id: Option<i64>,
    },
    GrimForest {
        difficulty: String,
        stage: Option<i64>,
        #[serde(rename = "stageId")]
        stage_id: Option<i64>,
    },
    /// A region of a `stages`-shaped area the runner CAN open — Story,
    /// Faction Wars, Cursed City — through that area's per-region door
    /// (SSOT `areas.areaDoors`, driven by `GameLink::open_stage_area`).
    ///
    /// `area` is the `AreaTypeId` the door is keyed by and `region` the
    /// corpus key; both are carried because the door needs the first and
    /// naming the place needs the second.
    StageArea {
        area: String,
        region: String,
        difficulty: String,
        stage: Option<i64>,
        #[serde(rename = "stageId")]
        stage_id: Option<i64>,
    },
    /// A stage the app can NAME but not yet open — Siege and the coop World
    /// Boss, whose doors are unprobed (BACKLOG A16). `region` is the corpus
    /// key. An area gains a door in the SSOT and its places become
    /// [`FightPlace::StageArea`] instead; nothing here changes.
    Stage {
        region: String,
        difficulty: String,
        stage: Option<i64>,
        #[serde(rename = "stageId")]
        stage_id: Option<i64>,
    },
}

impl FightPlace {
    /// The game's own stage id a place carries; None for the arenas.
    pub fn stage_id(&self) -> Option<i64> {
        match self {
            FightPlace::Arena { .. } | FightPlace::Arena3x3 | FightPlace::LiveArena => None,
            FightPlace::Dungeon { stage_id, .. }
            | FightPlace::ClanBoss { stage_id, .. }
            | FightPlace::DoomTower { stage_id, .. }
            | FightPlace::GrimForest { stage_id, .. }
            | FightPlace::StageArea { stage_id, .. }
            | FightPlace::Stage { stage_id, .. } => *stage_id,
        }
    }
}

// ------------------------------- the corpus ---------------------------------

#[derive(Debug, Deserialize)]
struct Stages {
    areas: Vec<Area>,
    regions: Vec<Region>,
    #[serde(default, rename = "clanBosses")]
    clan_bosses: HashMap<String, ClanBossCorpus>,
}

#[derive(Debug, Deserialize)]
struct Area {
    key: String,
    #[serde(default)]
    regions: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct Region {
    id: Option<i64>,
    key: String,
    /// The game's own name for it, as the corpus was dumped.
    #[serde(default)]
    name: Option<String>,
    area: String,
    #[serde(default)]
    difficulties: Ladders,
}

/// A region's ladders IN CORPUS ORDER — easiest first, the way the game
/// lists them and the picker relies on ("the strongest tier" is the last
/// one). A map would lose the order, so the entries are kept as read.
#[derive(Debug, Default)]
struct Ladders(Vec<(String, Ladder)>);

impl Ladders {
    fn get(&self, key: &str) -> Option<&Ladder> {
        self.0.iter().find(|(k, _)| k == key).map(|(_, l)| l)
    }

    fn iter(&self) -> impl Iterator<Item = (&String, &Ladder)> {
        self.0.iter().map(|(k, l)| (k, l))
    }

    /// The STRONGEST ladder — the picker's default for a region, and what a
    /// place written without a difficulty falls to. Ranked by the SSOT's
    /// `areas.difficultyOrder`; the embedded corpus is a sorted map, so the
    /// file's own order cannot be trusted here (it can in the browser, where
    /// the picker reads the same file with its order intact).
    fn strongest(&self) -> Option<(&String, &Ladder)> {
        let order = &surface().areas.difficulty_order;
        let rank = |k: &str| order.iter().position(|d| d == k).map(|i| i as i64).unwrap_or(-1);
        self.0.iter().max_by_key(|(k, _)| rank(k)).map(|(k, l)| (k, l))
    }
}

impl<'de> Deserialize<'de> for Ladders {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> serde::de::Visitor<'de> for V {
            type Value = Ladders;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a map of difficulty key to ladder")
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut m: A,
            ) -> Result<Ladders, A::Error> {
                let mut out = Vec::new();
                while let Some((k, v)) = m.next_entry::<String, Ladder>()? {
                    out.push((k, v));
                }
                Ok(Ladders(out))
            }
        }
        d.deserialize_map(V)
    }
}

#[derive(Debug, Deserialize)]
struct Ladder {
    #[serde(default)]
    ids: Vec<i64>,
    /// 1-based positions in `ids` that are not numbered stages (a Doom
    /// Tower's secret rooms).
    #[serde(default)]
    secret: Vec<usize>,
}

#[derive(Debug, Deserialize)]
struct ClanBossCorpus {
    boss: String,
    #[serde(default)]
    tiers: Vec<Tier>,
}

#[derive(Debug, Deserialize)]
struct Tier {
    id: String,
    #[serde(default)]
    stages: Vec<TierStage>,
}

#[derive(Debug, Deserialize)]
struct TierStage {
    #[serde(rename = "stageId")]
    stage_id: i64,
}

fn stages() -> &'static Stages {
    static STAGES: OnceLock<Stages> = OnceLock::new();
    STAGES.get_or_init(|| {
        serde_json::from_str(STAGES_JSON)
            .expect("docs/reference/data/stages.json matches the shape")
    })
}

/// Every l10n key the stage corpus names its areas and regions by — what the
/// game-names store reads in the client's language.
pub fn stage_name_keys() -> Vec<String> {
    #[derive(Deserialize)]
    struct Named {
        #[serde(rename = "nameKey", default)]
        name_key: Option<String>,
    }
    #[derive(Deserialize)]
    struct File {
        #[serde(default)]
        areas: Vec<Named>,
        #[serde(default)]
        regions: Vec<Named>,
    }
    serde_json::from_str::<File>(STAGES_JSON)
        .map(|f| f.areas.into_iter().chain(f.regions).filter_map(|n| n.name_key).collect())
        .unwrap_or_default()
}

/// Where a stage id SITS: its corpus region, the ladder that holds it and
/// its 1-based rung. A clan boss keeps its stages in the tier table rather
/// than on a ladder, so they are indexed the same way with the tier as the
/// ladder — the twin of the TS `stagePlaceOf`.
pub struct StagePlace {
    pub region: String,
    pub difficulty: String,
    pub stage: i64,
}

fn stage_places() -> &'static HashMap<i64, StagePlace> {
    static PLACES: OnceLock<HashMap<i64, StagePlace>> = OnceLock::new();
    PLACES.get_or_init(|| {
        let c = stages();
        let mut out = HashMap::new();
        // The clan-boss tiers FIRST, as in the TS twin: the boss's region also
        // lists the same ids on a bare "None" ladder, and a place that names a
        // Brutal Demon Lord must resolve to its tier, not to that ladder.
        for (area_key, boss) in &c.clan_bosses {
            let Some(region_key) = c
                .areas
                .iter()
                .find(|a| &a.key == area_key)
                .and_then(|a| a.regions.first())
                .cloned()
            else {
                continue;
            };
            for tier in &boss.tiers {
                for (i, s) in tier.stages.iter().enumerate() {
                    out.entry(s.stage_id).or_insert_with(|| StagePlace {
                        region: region_key.clone(),
                        difficulty: tier.id.clone(),
                        stage: i as i64 + 1,
                    });
                }
            }
        }
        for region in &c.regions {
            for (difficulty, ladder) in region.difficulties.iter() {
                for (i, id) in ladder.ids.iter().enumerate() {
                    // FIRST writer wins, as in the TS twin.
                    out.entry(*id).or_insert_with(|| StagePlace {
                        region: region.key.clone(),
                        difficulty: difficulty.clone(),
                        stage: i as i64 + 1,
                    });
                }
            }
        }
        out
    })
}

pub fn stage_place_of(stage_id: i64) -> Option<&'static StagePlace> {
    if stage_id <= 0 {
        return None;
    }
    stage_places().get(&stage_id)
}

/// Whether a stage id is a PvP fight (SSOT `areas.pvpAreas`: Classic Arena,
/// Tag Team, Live Arena, Siege) — the twin of the TS `placeIsPvp`. Each of
/// the four is a corpus region with one ladder, so its stage ids resolve.
pub fn stage_is_pvp(stage_id: i64) -> bool {
    stage_place_of(stage_id)
        .and_then(|at| region_by_key(&at.region))
        .is_some_and(|r| surface().areas.pvp_areas.contains(&r.area))
}

fn region_by_key(key: &str) -> Option<&'static Region> {
    stages().regions.iter().find(|r| r.key == key)
}

/// A ladder's NUMBERED stage ids in order (a Doom Tower's secret rooms left
/// out by position); empty for a ladder the corpus does not know. The twin
/// of the TS `ladderIds`, which filters the same way.
pub fn ladder_stage_ids(region_key: &str, difficulty: &str) -> Vec<i64> {
    let Some(l) = region_by_key(region_key)
        .and_then(|r| r.difficulties.0.iter().find(|(k, _)| k == difficulty))
        .map(|(_, l)| l)
    else {
        return Vec::new();
    };
    l.ids
        .iter()
        .enumerate()
        .filter(|(i, _)| !l.secret.contains(&(i + 1)))
        .map(|(_, id)| *id)
        .collect()
}

/// [`ladder_stage_ids`] of a region's FIRST ladder — for a region with one
/// ladder (an Iron Twins affinity), whatever the corpus keys it by.
pub fn first_ladder_stage_ids(region_key: &str) -> Vec<i64> {
    region_by_key(region_key)
        .and_then(|r| r.difficulties.0.first())
        .map(|(d, _)| ladder_stage_ids(region_key, d))
        .unwrap_or_default()
}

/// A region's own game name (Cobblemarket); its key where the corpus has none.
pub fn region_name(key: &str) -> &str {
    region_by_key(key).and_then(|r| r.name.as_deref()).unwrap_or(key)
}

/// Whether a stage is one of a region's, on any difficulty.
pub fn region_has_stage(region_key: &str, stage_id: i64) -> bool {
    region_by_key(region_key).is_some_and(|r| {
        r.difficulties.0.iter().any(|(d, _)| ladder_stage_ids(region_key, d).contains(&stage_id))
    })
}

/// Every region of an area, in corpus order.
pub fn regions_of_area(area: &str) -> Vec<&'static str> {
    stages().regions.iter().filter(|r| r.area == area).map(|r| r.key.as_str()).collect()
}

/// The `AreaTypeId` of a corpus region whose area has a PER-REGION door
/// (SSOT `areas.areaDoors`), or None for a region in an area with none — a
/// dungeon (it has its own door), an arena, or an area still unprobed.
///
/// The store's migration uses this to decide which stored `stage` places can
/// be opened now; `place_of_pick` makes the same decision for a fresh pick.
pub fn area_with_door_of_region(region_key: &str) -> Option<&'static str> {
    let area = region_by_key(region_key)?.area.as_str();
    surface().areas.area_doors.contains_key(area).then_some(area)
}

/// The `navigation.dungeonRegions` key for a corpus region, if the runner has
/// a door for it.
fn dungeon_nav_key(region: &Region) -> Option<String> {
    let id = region.id?;
    surface().navigation.dungeon_regions.iter().find(|(_, rid)| **rid == id).map(|(k, _)| k.clone())
}

/// The arena place an area is, through the SSOT's `areas.arenaAreas` — keyed
/// by the place's own serde tag, so the variant is built from it.
fn arena_place(area: &str) -> Option<FightPlace> {
    let (tag, _) = surface().areas.arena_areas.iter().find(|(_, a)| *a == area)?;
    serde_json::from_value(serde_json::json!({ "t": tag })).ok()
}

/// The place a corpus pick means — the twin of the TS `placeOfPick`. None
/// only for a region this build's corpus places nowhere.
pub fn place_of_pick(
    region_key: &str,
    difficulty: &str,
    stage: Option<i64>,
    stage_id: Option<i64>,
) -> Option<FightPlace> {
    let region = region_by_key(region_key)?;
    let area = region.area.as_str();
    if let Some(boss) = stages().clan_bosses.get(area) {
        return Some(FightPlace::ClanBoss {
            boss: boss.boss.clone(),
            difficulty: difficulty.to_string(),
            stage_id,
        });
    }
    let shape = surface().areas.stage_shapes.get(area).map(String::as_str).unwrap_or("stages");
    match shape {
        "tower" => Some(FightPlace::DoomTower {
            difficulty: difficulty.to_string(),
            floor: stage.unwrap_or(1),
            stage_id,
        }),
        "roguelike" => {
            Some(FightPlace::GrimForest { difficulty: difficulty.to_string(), stage, stage_id })
        }
        "none" => arena_place(area),
        // A dungeon first (its own door), then an area whose per-region door
        // the SSOT names, and only then the bare stage — the last is "no door
        // yet", not a kind of place.
        _ => match dungeon_nav_key(region) {
            Some(nav) => Some(FightPlace::Dungeon {
                region: nav,
                difficulty: difficulty.to_string(),
                stage: stage.unwrap_or(1),
                stage_id,
            }),
            None if surface().areas.area_doors.contains_key(area) => Some(FightPlace::StageArea {
                area: area.to_string(),
                region: region_key.to_string(),
                difficulty: difficulty.to_string(),
                stage,
                stage_id,
            }),
            None => Some(FightPlace::Stage {
                region: region_key.to_string(),
                difficulty: difficulty.to_string(),
                stage,
                stage_id,
            }),
        },
    }
}

/// The place a bare stage id names — the twin of the TS `placeOfStageId`.
pub fn place_of_stage_id(stage_id: i64) -> Option<FightPlace> {
    let at = stage_place_of(stage_id)?;
    place_of_pick(&at.region, &at.difficulty, Some(at.stage), Some(stage_id))
}

/// The `AreaTypeId` a place is in; None for one the corpus cannot place.
pub fn area_of_place(place: &FightPlace) -> Option<&'static str> {
    // An arena IS its area (`areas.arenaAreas`, keyed by the place's tag).
    let tag = serde_json::to_value(place).ok()?.get("t")?.as_str()?.to_owned();
    match surface().areas.arena_areas.get(&tag) {
        Some(a) => Some(a.as_str()),
        None => corpus_region_of(place).map(|r| r.area.as_str()),
    }
}

/// The corpus region a place sits in, by stage id when it carries one, else
/// by its handles.
fn corpus_region_of(place: &FightPlace) -> Option<&'static Region> {
    if let Some(at) = place.stage_id().and_then(stage_place_of) {
        return region_by_key(&at.region);
    }
    match place {
        FightPlace::Dungeon { region, .. } => {
            let id = *surface().navigation.dungeon_regions.get(region)?;
            stages().regions.iter().find(|r| r.id == Some(id))
        }
        FightPlace::StageArea { region, .. } | FightPlace::Stage { region, .. } => {
            region_by_key(region)
        }
        FightPlace::ClanBoss { boss, .. } => {
            let area = stages().clan_bosses.iter().find(|(_, b)| &b.boss == boss)?.0;
            first_region_of_area(area)
        }
        FightPlace::DoomTower { .. } => first_region_of_shape("tower"),
        FightPlace::GrimForest { .. } => first_region_of_shape("roguelike"),
        _ => None,
    }
}

fn first_region_of_area(area: &str) -> Option<&'static Region> {
    stages().regions.iter().find(|r| r.area == area)
}

fn first_region_of_shape(shape: &str) -> Option<&'static Region> {
    let area = surface().areas.stage_shapes.iter().find(|(_, s)| s.as_str() == shape)?.0;
    first_region_of_area(area)
}

/// A place with its stage id filled in from its handles — the twin of the TS
/// `completePlace`. A difficulty the region does not ladder falls to the
/// STRONGEST tier (the picker's default, and what the runner effectively
/// opened for a place written without one). A place that already carries an
/// id, an arena, or one the corpus cannot name comes back as it was.
pub fn complete_place(place: FightPlace) -> FightPlace {
    if place.stage_id().is_some() {
        return place;
    }
    let Some(region) = corpus_region_of(&place) else { return place };
    if let FightPlace::ClanBoss { boss, difficulty, .. } = &place {
        let stage_id = stages()
            .clan_bosses
            .get(region.area.as_str())
            .and_then(|b| b.tiers.iter().find(|t| &t.id == difficulty))
            .and_then(|t| t.stages.first())
            .map(|s| s.stage_id);
        return FightPlace::ClanBoss {
            boss: boss.clone(),
            difficulty: difficulty.clone(),
            stage_id,
        };
    }
    let wanted = match &place {
        FightPlace::Dungeon { difficulty, .. }
        | FightPlace::DoomTower { difficulty, .. }
        | FightPlace::GrimForest { difficulty, .. }
        | FightPlace::StageArea { difficulty, .. }
        | FightPlace::Stage { difficulty, .. } => difficulty.as_str(),
        _ => return place,
    };
    let (difficulty, ladder) = match region.difficulties.get(wanted) {
        Some(l) => (wanted.to_string(), l),
        None => match region.difficulties.strongest() {
            Some((k, l)) => (k.clone(), l),
            None => return place,
        },
    };
    let step = match &place {
        FightPlace::Dungeon { stage, .. } => *stage,
        FightPlace::DoomTower { floor, .. } => *floor,
        FightPlace::GrimForest { stage, .. }
        | FightPlace::StageArea { stage, .. }
        | FightPlace::Stage { stage, .. } => stage.unwrap_or(ladder.ids.len() as i64),
        _ => return place,
    };
    let stage_id = usize::try_from(step - 1).ok().and_then(|i| ladder.ids.get(i)).copied();
    match place {
        FightPlace::Dungeon { region, stage, .. } => {
            FightPlace::Dungeon { region, difficulty, stage, stage_id }
        }
        FightPlace::DoomTower { floor, .. } => {
            FightPlace::DoomTower { difficulty, floor, stage_id }
        }
        FightPlace::GrimForest { .. } => {
            FightPlace::GrimForest { difficulty, stage: Some(step), stage_id }
        }
        FightPlace::StageArea { area, region, .. } => {
            FightPlace::StageArea { area, region, difficulty, stage: Some(step), stage_id }
        }
        FightPlace::Stage { region, .. } => {
            FightPlace::Stage { region, difficulty, stage: Some(step), stage_id }
        }
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tower_ladder_lists_its_floors_without_the_secret_rooms() {
        let ids = ladder_stage_ids("DoomTower1", "Hard");
        assert_eq!(ids.len(), 120);
        assert_eq!((ids[0], ids[119]), (7012001, 7012120));
        assert!(ladder_stage_ids("DoomTower1", "Nope").is_empty());
    }

    #[test]
    fn a_dungeon_stage_id_names_its_place_with_a_driver() {
        // Dragon's Lair Normal 25 — the corpus's own id.
        let region = region_by_key("DragonsLair").expect("the corpus carries the Dragon's Lair");
        let id = region.difficulties.get("None").expect("the Normal ladder").ids[24];
        let place = place_of_stage_id(id).expect("resolves");
        assert!(
            matches!(&place, FightPlace::Dungeon { region, stage: 25, stage_id: Some(s), .. } if region == "dragon" && *s == id),
            "{place:?}"
        );
    }

    /// The three areas whose per-region door is probed route to `StageArea`
    /// and carry the area the door is keyed by; an area with no door stays a
    /// bare `Stage`. This is the routing the runner arm depends on — a place
    /// that came back `Stage` would report "no driver" for a mode we can open.
    #[test]
    fn an_area_with_a_door_becomes_a_stage_area_and_one_without_stays_bare() {
        // Banner Lord Crypt, Hard — a Faction Wars region.
        let place = place_of_pick("Fraction_BannerLords", "Hard", Some(1), None)
            .expect("the corpus places the crypt");
        assert!(
            matches!(&place, FightPlace::StageArea { area, region, .. }
                if area == "Fractions" && region == "Fraction_BannerLords"),
            "{place:?}"
        );
        // Siege has no probed door, so it must NOT claim one.
        let siege =
            place_of_pick("SiegeLayer1", "None", Some(1), None).expect("the corpus places siege");
        assert!(matches!(&siege, FightPlace::Stage { .. }), "{siege:?}");
        // A dungeon keeps its own door, which is a different route entirely.
        let dungeon = place_of_pick("DragonsLair", "None", Some(1), None).expect("resolves");
        assert!(matches!(&dungeon, FightPlace::Dungeon { .. }), "{dungeon:?}");
    }

    /// Every clan-boss tier the corpus can put into a place is one the SSOT
    /// can open, by the same spelling: a place carries the corpus's tier id,
    /// and a tier the runner cannot look up is a Play that stops on the boss
    /// screen.
    #[test]
    fn every_corpus_clan_boss_tier_names_an_ssot_tier() {
        for corpus in stages().clan_bosses.values() {
            let boss = surface().clan_boss.bosses.get(&corpus.boss).expect("the SSOT has the boss");
            for tier in &corpus.tiers {
                assert!(boss.tier(&tier.id).is_some(), "{} {}", corpus.boss, tier.id);
            }
        }
    }

    /// Every kind of place answers its area: an arena by its kind, the rest
    /// through the corpus.
    #[test]
    fn a_place_knows_its_area() {
        assert_eq!(area_of_place(&FightPlace::Arena3x3), Some("Arena3X3"));
        assert_eq!(area_of_place(&FightPlace::Arena { max_team_power: None }), Some("Arena"));
        let tower = FightPlace::DoomTower { difficulty: "Normal".into(), floor: 1, stage_id: None };
        assert_eq!(area_of_place(&tower), Some("DoomTower"));
    }

    /// Every `areas.arenaAreas` tag is a real `FightPlace` tag — a misspelt
    /// one would fail to build its place and the arena would place nowhere —
    /// and the place answers its area back.
    #[test]
    fn every_arena_area_names_a_place() {
        assert!(!surface().areas.arena_areas.is_empty());
        for (tag, area) in &surface().areas.arena_areas {
            let place = arena_place(area).unwrap_or_else(|| panic!("{tag} is no FightPlace tag"));
            assert_eq!(area_of_place(&place), Some(area.as_str()), "{tag}");
        }
    }

    /// The four PvP areas are PvP by stage id; a dungeon stage is not.
    #[test]
    fn the_four_pvp_areas_answer_by_stage_id() {
        for id in [3019001, 6019001, 9019001, 11019001] {
            assert!(stage_is_pvp(id), "{id} is PvP");
        }
        let dungeon = stages().regions.iter().find(|r| r.area == "Dungeon").unwrap();
        let id = dungeon.difficulties.iter().next().unwrap().1.ids[0];
        assert!(!stage_is_pvp(id));
        assert!(!stage_is_pvp(0));
    }

    /// A `StageArea` written without a stage id gets one from the corpus —
    /// the runner's door REQUIRES an id, so a place that skipped this would
    /// open nothing.
    #[test]
    fn a_stage_area_is_completed_to_a_real_stage_id() {
        let born = FightPlace::StageArea {
            area: "Fractions".into(),
            region: "Fraction_BannerLords".into(),
            difficulty: "Hard".into(),
            stage: Some(1),
            stage_id: None,
        };
        let done = complete_place(born);
        assert!(
            matches!(&done, FightPlace::StageArea { stage_id: Some(_), .. }),
            "the corpus fills the id: {done:?}"
        );
    }

    #[test]
    fn a_place_born_from_a_kind_is_completed_to_its_strongest_ladder() {
        let born = FightPlace::Dungeon {
            region: "dragon".into(),
            difficulty: String::new(),
            stage: 10,
            stage_id: None,
        };
        let done = complete_place(born);
        assert!(
            matches!(&done, FightPlace::Dungeon { difficulty, stage_id: Some(_), .. } if difficulty == "Hard"),
            "{done:?}"
        );
    }

    #[test]
    fn the_wire_shape_matches_the_typescript_twin() {
        let place = FightPlace::Dungeon {
            region: "dragon".into(),
            difficulty: "Hard".into(),
            stage: 10,
            stage_id: Some(14021010),
        };
        let json = serde_json::to_value(&place).unwrap();
        assert_eq!(
            json,
            serde_json::json!({"t": "dungeon", "region": "dragon", "difficulty": "Hard", "stage": 10, "stageId": 14021010})
        );
        let arena: FightPlace =
            serde_json::from_value(serde_json::json!({"t": "arena", "max_team_power": null}))
                .unwrap();
        assert_eq!(arena, FightPlace::Arena { max_team_power: None });
    }
}
