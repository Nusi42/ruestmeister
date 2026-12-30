//! Typed access to the reverse-engineered game-constant SSOT.
//!
//! The constants live once in `shared/game-surface.json` (reviewed on game
//! updates) and are shared with the C# plugin and the TypeScript UI. This
//! module embeds that file at compile time and deserializes it once — so a
//! malformed SSOT fails loudly on first use, and no game-derived string is
//! ever duplicated in Rust code. Reference `surface().arena.dialogs.battle_finish`
//! rather than writing the literal.

use serde::Deserialize;
use std::collections::HashMap;
use std::sync::OnceLock;

/// The SSOT as the build embedded it: `shared/game-surface.json` with every
/// `_`-prefixed annotation key stripped (see `build.rs`). The committed file is
/// the reviewable source; the binary carries only what the code reads.
const JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/game-surface.json"));

/// The whole game-surface SSOT, deserialized once.
///
/// On a thread of its own: unoptimized, the derived deserializer of this
/// many nested structs takes about 1 MB of stack — all a Windows main
/// thread has. A first call from the app's setup (a store migration)
/// overflowed it, so no caller may depend on where it stands.
pub fn surface() -> &'static Surface {
    static SURFACE: OnceLock<Surface> = OnceLock::new();
    SURFACE.get_or_init(|| {
        std::thread::scope(|s| {
            std::thread::Builder::new()
                .stack_size(16 << 20)
                .spawn_scoped(s, || {
                    let mut surface: Surface = serde_json::from_str(JSON)
                        .expect("shared/game-surface.json is valid and matches the schema");
                    resolve_resource_refs(&mut surface);
                    surface
                })
                .expect("a thread to read the game surface on")
                .join()
                .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
        })
    })
}

/// A `resources` entry may `ref` the path where its property name already
/// stands (`_resourcesComment`): resolved here, once, so every reader sees
/// a plain `name`. A ref to nothing is a broken SSOT and panics at load.
fn resolve_resource_refs(surface: &mut Surface) {
    let raw: serde_json::Value = serde_json::from_str(JSON).expect("SSOT parses");
    for r in &mut surface.resources {
        let Some(path) = r.ref_path.take() else { continue };
        let pointer = format!("/{}", path.replace('.', "/"));
        r.name = raw
            .pointer(&pointer)
            .and_then(serde_json::Value::as_str)
            .unwrap_or_else(|| panic!("SSOT resources ref {path} is not a string"))
            .to_owned();
    }
}

impl Surface {
    /// A member of the account's Resources object as a model chain:
    /// `paths.resourcesRoot` joined with the member, so the root is spelled
    /// once however many members are read under it.
    pub fn resource_chain(&self, member: &str) -> String {
        format!("{}.{member}", self.paths.resources_root)
    }

    /// The account's raw resource dictionary (`Dictionary<ResourceTypeId,
    /// double>`, SSOT `_resourceIdsComment`): the Resources type's
    /// `price.rawValues` member under `paths.resourcesRoot`.
    pub fn raw_values_path(&self) -> String {
        self.resource_chain(&self.price.raw_values)
    }

    /// The resource flagged with a spend signal, by name. Every signal has
    /// exactly one entry (a test holds it), so a missing one is a broken SSOT.
    pub fn spend_name(&self, signal: SpendSignal) -> &str {
        self.resources
            .iter()
            .find(|r| r.spend_signal == Some(signal))
            .map(|r| r.name.as_str())
            .unwrap_or_else(|| panic!("SSOT resources carry no {signal:?} spend signal"))
    }

    /// The model chain of one spend proxy: its resource (`spend_name`) under
    /// `paths.resourcesRoot`.
    pub fn spend_path(&self, signal: SpendSignal) -> String {
        self.resource_chain(self.spend_name(signal))
    }
}

/// The raw SSOT JSON — the game-truth verifier walks it generically so its
/// check list is DERIVED from the manifest and cannot drift from it.
pub fn raw_json() -> &'static str {
    JSON
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Surface {
    pub paths: Paths,
    pub commands: Commands,
    pub quests: Quests,
    pub inbox: Inbox,
    pub energy: Energy,
    pub resources: Vec<Resource>,
    /// The account's resources as the game keys them, and where the game's
    /// own picture/name lookup for each lives (see `_resourceIdsComment`).
    pub resource_ids: ResourceIds,
    /// Summoning shards — their own list, not resources (`_shardsComment`).
    pub shards: ShardsSurface,
    /// The game's summon rules and its 2x summon events (`_summonsComment`).
    pub summons: SummonsSurface,
    /// What the Farm page reads to level champions, events included
    /// (SSOT `_levelingComment`).
    pub leveling: Leveling,
    pub arena: Arena,
    pub battle: Battle,
    pub dungeon: Dungeon,
    pub clan_boss: ClanBoss,
    pub price: PriceSurface,
    pub stage_drops: StageDropsSurface,
    pub heroes_selection: HeroesSelection,
    pub sell: Sell,
    /// The gear UPGRADE commands — the silver track (level 0..16).
    pub upgrade: Upgrade,
    pub sell_screen: SellScreen,
    /// The account's relics and gems: owned data, level/rank commands and the
    /// relic storage's tick-for-sale route (see the SSOT `_relicsComment`).
    pub relics: RelicsSurface,
    pub equip: Equip,
    /// The in-game FITTING ROOM (the client calls it the checkroom): a
    /// staging rack that recomputes the sheet without moving gear.
    pub checkroom: Checkroom,
    /// Champion models and the scenes they stand in, in the client's own
    /// files (`_showcaseComment`).
    pub showcase: Showcase,
    pub navigation: Navigation,
    /// Static-data list paths (skill/effect name maps) — verified by the dev
    /// diagnostics; primarily consumed by the C# plugin.
    pub static_data: StaticDataSurface,
    /// Walker bootstrap root types — verified by the dev diagnostics.
    pub bootstrap: Bootstrap,
    /// How Plarium Play is told to start the game.
    pub launcher: Launcher,
    /// Asset-art conventions (see the SSOT's `_skillSpriteComment`).
    pub icons: IconsSurface,
    /// The game's own out-of-battle stat calculators (BACKLOG A10).
    pub stat_oracle: StatOracle,
    /// Artifact domain constants (slots, stat kinds, main-stat legality).
    pub artifacts: ArtifactsSurface,
    /// Where a fight happens — the areas the account carries bonus rows for,
    /// and what each of those rows' columns means (see `_areasComment`).
    pub areas: AreasSurface,
    /// The Doom Tower map as a drivable surface (`_doomTowerComment`).
    pub doom_tower: DoomTowerSurface,
    /// What a routine's key legs read before they spend a key (`_keyLegsComment`).
    pub key_legs: KeyLegsSurface,
    /// Live Arena: its screen, the draft, the result (`_liveArenaComment`).
    pub live_arena: LiveArenaSurface,
    /// Canvas containers, command plumbing, and the modal message box.
    pub ui: UiSurface,
    /// The souls the account holds, and the Altar of Souls' Soul Collection
    /// (`_altarOfSoulsComment`).
    pub altar_of_souls: AltarOfSouls,
    /// Where the game keeps the names the app shows, in the client's own
    /// language (`_gameNamesComment`).
    pub game_names: GameNamesSurface,
}

/// The game's names in the client's language (SSOT `_gameNamesComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameNamesSurface {
    pub culture_path: String,
    pub english_prefix: String,
    pub missing_texts: Vec<String>,
    /// Template per family, `{id}` standing for the record id.
    pub keys: std::collections::BTreeMap<String, String>,
    /// Engine stat field -> the client's short name key.
    pub stats: std::collections::BTreeMap<String, String>,
    /// SSOT label path -> key.
    pub labels: std::collections::BTreeMap<String, String>,
    /// Catalog key -> key.
    pub catalog_words: std::collections::BTreeMap<String, String>,
}

/// An SSOT template's `{id}` filled in: every game key or format with a
/// record's number in it is spelled this one way.
pub fn fill_id(template: &str, id: impl std::fmt::Display) -> String {
    template.replace("{id}", &id.to_string())
}

impl GameNamesSurface {
    /// Family `family`'s key for `id`; None for a family the SSOT lacks.
    pub fn key(&self, family: &str, id: impl std::fmt::Display) -> Option<String> {
        self.keys.get(family).map(|t| fill_id(t, id))
    }
}

/// The Altar of Souls (SSOT `_altarOfSoulsComment`): which souls the account
/// holds, how a soul id names its record, and how the Soul Collection tab
/// ticks one.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AltarOfSouls {
    pub dialog: String,
    pub tabs: AltarTabs,
    pub soul_collection: SoulCollection,
    pub awaken: AwakenTab,
    pub souls: SoulsSurface,
}

/// The Awaken tab's champion list (SSOT `_awakenComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AwakenTab {
    pub heroes_list_path: String,
    pub slot_hero_path: String,
    pub hero_id_field: String,
    pub click_method: String,
    pub selected_hero_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AltarTabs {
    pub context_path: String,
    pub switch_method: String,
    pub items_field: String,
    pub values: std::collections::BTreeMap<String, i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SoulCollection {
    pub slots_list_path: String,
    pub slot_soul_id_path: String,
    pub slot_selected_path: String,
    pub slot_type_path: String,
    /// An IntProperty's backing field (the slot type's number).
    pub property_value_field: String,
    pub slot_types: std::collections::BTreeMap<String, i64>,
    pub click_method: String,
    pub cancel_method: String,
    pub selected_field: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SoulsSurface {
    pub owned_path: String,
    pub static_by_id_path: String,
    pub grade_field: String,
    pub rarity_field: String,
    pub base_hero_type_id_field: String,
    /// The soul id's fields, most significant first; every one but
    /// `baseHeroTypeId` is one digit.
    pub id_layout: Vec<String>,
    pub hero_id_digits: u32,
}

/// One soul id taken apart by the SSOT's `idLayout`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SoulId {
    pub grade: i64,
    /// The game's `HeroRarity` number (3 Rare … 6 Mythical).
    pub rarity: i64,
    pub base_type_id: i64,
}

impl SoulsSurface {
    /// Reads `id` right to left: the hero id's digits, then one digit per
    /// field of `idLayout` before it. `None` when the id is too short to
    /// hold them, names no hero, or holds no grade a soul has: one star at
    /// least, a champion's top rank (`heroType.maxGrade`) at most.
    pub fn decode(&self, id: i64) -> Option<SoulId> {
        let hero_mod = 10_i64.checked_pow(self.hero_id_digits)?;
        let base_type_id = id.rem_euclid(hero_mod);
        let mut rest = id / hero_mod;
        let (mut grade, mut rarity) = (None, None);
        for field in self.id_layout.iter().rev().filter(|f| *f != "baseHeroTypeId") {
            if rest == 0 {
                return None;
            }
            let digit = rest % 10;
            rest /= 10;
            match field.as_str() {
                "grade" => grade = Some(digit),
                "rarity" => rarity = Some(digit),
                _ => {}
            }
        }
        (base_type_id > 0 && rest == 0).then_some(())?;
        let grade =
            grade.filter(|g| (1..=surface().static_data.hero_type.max_grade).contains(g))?;
        Some(SoulId { grade, rarity: rarity?, base_type_id })
    }
}

/// Live Arena's sessions of a day: an AppModel list path, and the field
/// names of each period's open and close time of day.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveArenaSchedule {
    pub periods: String,
    pub open: String,
    pub close: String,
    pub hour: String,
    pub minute: String,
}

/// Live Arena (SSOT `_liveArenaComment`). Property paths read through
/// `arena.board.getter`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveArenaSurface {
    pub dialog: String,
    pub screen: String,
    pub tokens: String,
    pub token_resource: i64,
    pub battle_tab: String,
    pub schedule_active: String,
    pub schedule_timer: String,
    /// The day's sessions off static data (`_scheduleComment`).
    pub schedule: LiveArenaSchedule,
    pub find: String,
    pub daily_quest: String,
    pub regular_quest: String,
    pub quest_state: String,
    pub quest_progress: String,
    pub quest_claim: String,
    pub daily_wins: String,
    pub stage_state: String,
    pub stage_claim: String,
    pub reward_ready: i64,
    pub milestones: Vec<String>,
    pub milestone_state: String,
    pub milestone_claim: String,
    pub season_chest: String,
    pub season_chest_ready: String,
    pub season_chest_claim: String,
    pub matchmaking_dialog: String,
    pub matchmaking_cancel: String,
    pub win_streak_register_context: String,
    pub win_streak_register: String,
    pub draft_dialog: String,
    pub enemy_points: String,
    pub player_points: String,
    pub player_season_points: String,
    pub enemy_season_points: String,
    pub league: String,
    pub enemy_name: String,
    pub enemy_level: String,
    pub enemy_clan: String,
    pub clan_name: String,
    pub clan_tag: String,
    pub clan_level: String,
    pub clan_power: String,
    pub clan_rank: String,
    pub enemy_first_places: String,
    pub enemy_first_places_season: String,
    pub enemy_user: String,
    pub enemy_user_id: String,
    pub note_total_power: String,
    pub note_la_wins: String,
    pub note_la_losses: String,
    pub note_season_wins: String,
    pub note_season_losses: String,
    /// Nullable<Int32> fields on a squad's dump (`_draftReadComment`).
    pub leader_slot: String,
    pub banned_slot: String,
    pub phase_path: String,
    pub phase: String,
    pub phases: LiveArenaPhases,
    pub is_player_turn: String,
    pub can_confirm: String,
    pub confirm: String,
    pub rows: String,
    pub our_squad: String,
    pub their_squad: String,
    pub slots: String,
    pub slot_hero_id: String,
    pub slot_avatar: String,
    pub select_slot: String,
    pub finish_dialog: String,
    pub finish_overlay: String,
    pub overlay_victory: String,
    pub points_delta: String,
    pub close: String,
}

#[derive(Debug, Deserialize)]
pub struct LiveArenaPhases {
    pub pick: i64,
    pub ban: i64,
    pub leader: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiSurface {
    pub message_box: MessageBoxSurface,
}

/// The game's modal message box. It is parented under its OWN canvas container,
/// so a blocking box is invisible to anything that only looks at dialogs —
/// while it is up the screen underneath takes no input and every bridge call
/// still answers `ok`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageBoxSurface {
    /// GameObject name — addressed like a dialog, but carries NO view prefix.
    pub object_name: String,
    pub buttons_path: String,
    pub button_text_path: String,
    pub button_click_method: String,
    /// The X. On a CONFIRMATION box this answers "no" and discards whatever
    /// raised the box — never a neutral way out (see `ui.messageBox._dismissComment`).
    pub dismiss_method: String,
    pub title_path: String,
    pub message_path: String,
    pub property_value_field: String,
    /// Localized button labels by role. Language-dependent by nature: extend
    /// the SSOT rather than matching text in code.
    pub labels: MessageBoxLabels,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageBoxLabels {
    pub confirm: Vec<String>,
    pub cancel: Vec<String>,
    /// The game's error box's way back in (`_relogComment`).
    pub relog: Vec<String>,
    /// Support and report buttons: the player's own to press, never ours.
    pub forbidden: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AreasSurface {
    /// Column key -> what it adds. The SEMANTICS of an area bonus (which axis,
    /// percent or flat) live here because the solver needs them; the per-level
    /// VALUES are a corpus the frontend owns.
    pub bonus_tracks: HashMap<String, AreaTrack>,
    /// Observatory bonus row -> the regions/areas it covers. The one thing
    /// the game does not state itself; everything else about areas lives in
    /// the `stages`/`area-bonuses` corpora (see the SSOT's `_areasComment`).
    pub bonus_location_scope: HashMap<String, AreaScope>,
    /// `AreaTypeId` -> how its stages are laid out ("stages", "tower",
    /// "roguelike", "clanBoss", "none") — what decides which `FightPlace`
    /// variant a region becomes (`place.rs`).
    #[serde(default)]
    pub stage_shapes: HashMap<String, String>,
    /// `AreaTypeId` -> the key in `navigation.transitions.targets` of the
    /// PER-REGION door that opens it (`areas.areaDoors`). Only the
    /// `stages`-shaped areas that are not dungeons appear: a dungeon goes
    /// through `navigation.dungeon_regions`, and an area absent here has no
    /// door yet, which is what the runner says out loud.
    #[serde(default)]
    pub area_doors: HashMap<String, String>,
    /// An arena place's tag (`FightPlace`'s `t`) -> its `AreaTypeId`
    /// (`areas.arenaAreas`): an arena has no stage, so this is the join.
    #[serde(default)]
    pub arena_areas: HashMap<String, String>,
    /// `AreaTypeId` -> the region screen its door lands on, and the picker one
    /// stage row away (`areas.regionScreens`). A door opens the REGION, not
    /// the fight: without clicking a row there is no picker, so an area
    /// missing here stops at the screen.
    #[serde(default)]
    pub region_screens: HashMap<String, RegionScreen>,
    /// How a stage list is walked — shared by the dungeon and every region
    /// screen, because all of them carry the same row shape
    /// (`areas.stageList`).
    pub stage_list: StageList,
    pub lifetime_results: LifetimeResults,
    /// The game's own `DifficultyId` order, easiest first — what ranks a
    /// region's ladders (`place.rs`): the embedded corpus is a sorted map, so
    /// the order has to be stated rather than read off the file.
    #[serde(default)]
    pub difficulty_order: Vec<String>,
    /// The `AreaTypeId`s that are PvP content (`areas.pvpAreas`) — the
    /// archive keeps their battles under a count cap of their own.
    #[serde(default)]
    pub pvp_areas: Vec<String>,
    /// `AreaTypeId` -> the `navigation.transitions.targets` key whose gate
    /// says whether the area can be played now (`areas.areaGates`).
    #[serde(default)]
    pub area_gates: HashMap<String, String>,
}

/// Regions open only while an event runs (`areas._lifetimeResultsComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LifetimeResults {
    /// Region key -> where its event's window is read.
    pub event_windows: std::collections::BTreeMap<String, EventWindow>,
}

/// One event's record on the game's DynamicData, and its start and end.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventWindow {
    pub data: String,
    pub from: String,
    pub to: String,
}

/// What a stage can drop, in static data (`stageDrops._comment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageDropsSurface {
    pub list: String,
    pub every_win: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub resource_type: String,
    pub resource: String,
    pub item_type: String,
    pub item: String,
    pub weight: String,
    pub min: String,
    pub max: String,
    pub temporary: String,
    pub gear: StageGear,
}

/// What a stage's gear sells for: the game's calculators, and each gear
/// kind's weight tables.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageGear {
    pub data_path: String,
    pub price_method: String,
    pub sell_method: String,
    pub kinds: HashMap<String, GearOdds>,
}

/// Where a gear kind's weights stand, under the stage.
#[derive(Debug, Deserialize)]
pub struct GearOdds {
    pub slot: String,
    pub rank: String,
    pub rarity: String,
    pub set: String,
}

/// One area's region screen: the stage list, and the picker a row opens.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionScreen {
    pub list: String,
    pub heroes_selection: String,
}

/// The row shape a stage list is walked with. One copy for every screen that
/// lists stages — the dungeon's and each region's are identical, so a caller
/// passes the DIALOGS and shares this.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageList {
    pub stages_path: String,
    pub row_id: String,
    pub row_click: String,
    /// `get_Value()` — reads the MVVM `*Property` wrapper a row's id sits in.
    pub property_read_method: String,
    /// The field that wrapper's payload lands in (`_value`).
    pub property_value: String,
    /// The list's difficulty (an IntProperty of `difficulty_enum` values),
    /// switched by `set_difficulty(value, null)`; a stage's own is
    /// `stage_difficulty` on its static record, as an enum name.
    pub difficulty: String,
    pub set_difficulty: String,
    pub stage_difficulty: String,
    pub difficulty_enum: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AreaTrack {
    /// `artifacts.statKinds` id this adds to, or None when it is not a sheet
    /// stat at all (Ignore DEF folds into the damage objective instead).
    pub stat: Option<i64>,
    /// True = a fraction of the base stat; false = flat points.
    pub percent: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AreaScope {
    /// Whole `AreaTypeId`s this row covers (Faction Wars, Doom Tower, …).
    #[serde(default)]
    pub areas: Vec<String>,
    /// Individual `RegionTypeId`s (the dungeons that carry their own row).
    #[serde(default)]
    pub regions: Vec<String>,
    /// Only where no single region or area names the row well.
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatOracle {
    pub extensions_type: String,
    /// Rounded variant — kept for probes; the store sync uses the unrounded
    /// method so every BattleStats field decodes uniformly as raw Fixed.
    pub stat_bonuses_method: String,
    pub stat_bonuses_method_unrounded: String,
    pub base_stats_method: String,
    pub per_source: HashMap<String, String>,
    /// Completed-set bonus list builder: GetArtifactSetBonuses(List<ArtifactSetup>)
    /// -> List<ArtifactSetSetup> — the third argument of CalcMasteriesBonus.
    pub set_bonuses_method: String,
    /// GetMasteryBonusValue(StatBonus, BattleStats, List<ArtifactSetSetup>) —
    /// one mastery's isolated sheet (the parity harness feeds it the
    /// Lore-of-Steel StatBonus).
    pub mastery_bonus_value_method: String,
    pub artifact_extensions_type: String,
    pub hero_artifacts_method: String,
    pub artifact_setup_type: String,
    pub artifact_setup_factory: String,
    pub building_setup_type: String,
    pub building_capitol_factory: String,
    pub academy_setup_type: String,
    /// AcademySetup.Create(UserAcademyGuardiansData, HeroType) — guardians are
    /// per-faction, so the call takes the hero's own type.
    pub academy_setup_factory: String,
    /// Hero member holding its HeroType (Create's second argument).
    pub hero_type_field: String,
    pub relic_extensions_type: String,
    /// Relic-by-id accessor mapped over a hero's relic-id list (the game has
    /// no direct hero-relics collection; see the SSOT comment).
    pub relic_by_id_method: String,
    /// HeroRelicData member listing the hero's equipped relic ids.
    pub relic_ids_field: String,
    pub element_enum_type: String,
    pub arena_league_enum_type: String,
    pub arena_league_path: String,
    /// Enum member name meaning "no league yet".
    pub arena_league_none: String,
    /// Element member values keyed by the hero-corpus affinity string.
    pub elements: HashMap<String, i64>,
    /// HeroMetamorphForm member values by name.
    pub metamorph_forms: HashMap<String, i64>,
    pub paths: StatOraclePaths,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatOraclePaths {
    pub artifact_data: String,
    pub village_data: String,
    pub academy_guardians: String,
    pub relics_data: String,
    /// Dictionary hero-id → HeroRelicData; `#<id>` fails to resolve for a
    /// hero without relics (that is the "has relics" signal).
    pub relics_by_hero_id: String,
    /// The account's AREA BONUSES: ObservatoryLocationId → StatKindId →
    /// level. Account-specific; the per-level VALUES are game data and live
    /// in the `area-bonuses` corpus.
    pub observatory_levels: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactsSurface {
    /// kindId (as string key) → slot name.
    pub slots: HashMap<String, String>,
    pub accessory_slots: Vec<u8>,
    /// Stat-block id (as string key) → engine stat name (battle.statFields).
    pub stat_kinds: HashMap<String, String>,
    /// Anomalous-accessory substat ids 11..18 (string keys) → key + the
    /// game's ArtifactStatKindId member (see the SSOT block's comment).
    #[serde(default)]
    pub anomalous_stat_kinds: HashMap<String, AnomalousStatKind>,
    /// Slot kindId (string key) → legal primary stats as "statId:flat|pct".
    pub main_stats: HashMap<String, Vec<String>>,
    /// Slot kindId (string key) → champion ascension rank required.
    pub slot_unlock_ascension: HashMap<String, i64>,
    /// Slot id → champion STAR rank required (Ring 4, Amulet 5, Banner 6) —
    /// a second gate alongside ascension; an accessory slot needs both.
    #[serde(default)]
    pub slot_unlock_rank: HashMap<String, i64>,
    /// Artifact field carrying an accessory's faction lock (0 = unrestricted).
    #[serde(default)]
    pub required_faction_field: String,
    /// The game's HeroFraction enum (probed live): member value
    /// (string key) → member NAME — joins `Artifact.RequiredFraction` with
    /// the hero corpus's stringified faction.
    pub faction_enum_type: String,
    pub factions: HashMap<String, String>,
    /// Localized display-name l10n key templates ({faction} = enum member
    /// name), tried in order by scripts/dump-heroes.mjs.
    pub faction_name_keys: Vec<String>,
}

/// One anomalous substat kind (SSOT `artifacts.anomalousStatKinds` values).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnomalousStatKind {
    /// Cross-tool stat key ("pveDmgPlus" … "dungeonDmgMinus").
    pub key: String,
    /// Game ArtifactStatKindId member name (captured live).
    pub game_kind: String,
    pub game_kind_id: i64,
    /// Where the stat applies ("pve" | "pvp" | "boss" | "dungeon").
    pub content: String,
    /// "dealt" increases damage dealt there; "taken" DECREASES damage
    /// taken there (a defensive bonus — never a penalty).
    pub direction: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconsSurface {
    pub skill_sprite: SkillSprite,
    /// Atlas sub-sprite suffix for champions without an id-named bundle
    /// asset (`{id}_avatar`); resolvable by name only once the game has
    /// rendered the champion (found live via Duhr 6480).
    pub avatar_sprite_suffix: String,
}

/// Champion kit-skill sprite naming, tried in order: plain champions use
/// `{hero}_s{slot}` (Marius 8730_s1..s4), form champions insert the form
/// segment `{hero}_f{form}_s{slot}` (Alaz 8630_f1_s1..s5). Captured live.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillSprite {
    pub name_formats: Vec<String>,
    /// Shared NPC passives (Almighty Immunity …) sit in hundreds of kits and
    /// belong to no hero's atlas: their art is named for the SKILL's own id.
    pub shared_name_formats: Vec<String>,
    pub default_form: i64,
    pub skill_slot_modulo: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaticDataSurface {
    pub skill_types_path: String,
    pub effect_types_path: String,
    /// The id field every static record carries (an `EffectType`'s, a
    /// `SkillType`'s) — the same name the plugin's name maps key on.
    pub id_field: String,
    pub localization: LocalizationSurface,
    pub hero_type: HeroTypeSurface,
    pub skill_type: SkillTypeSurface,
    /// A hero type by its id (`.<type id>`).
    pub hero_type_by_id_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillTypeSurface {
    /// The SkillBonusType whose book takes a turn off the cooldown.
    pub cooldown_bonus_type: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroTypeSurface {
    /// Hero rarity names in the game's enum ORDER, ascending (Common first).
    /// One rarity vocabulary for champions and gear — `artifacts.rarities`
    /// numbers the same names 1..6, which is what makes `index + 1` the
    /// rarity CODE a hero name maps to.
    pub rarity_order: Vec<String>,
    /// The level / rank (Grade) a champion can be raised to — the "Max level
    /// and ascension" theorycraft's target (SSOT `_maxProgressComment`).
    pub max_level: i64,
    pub max_grade: i64,
    /// The lowest rank a champion ascends at (SSOT `_maxProgressComment`).
    pub ascend_from_grade: i64,
    /// Health counts in this many: a type's base HP is scaled and rounded,
    /// then multiplied by it (SSOT `_hpUnitComment`).
    pub hp_unit: f64,
}

impl HeroTypeSurface {
    /// The top level of a rank: `max_level` shared evenly over the ranks (TS
    /// `maxLevelFor`).
    pub fn max_level_for(&self, grade: i64) -> i64 {
        grade * self.max_level / self.max_grade
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalizationSurface {
    /// Wrap marker embedded in `HasBreakSymbol` strings (hero short names) —
    /// display code swaps it for a plain space.
    pub break_symbol: String,
    /// The game's own baked fallback FORMAT for an unnamed internal
    /// sub-skill — `{id}` is the skill's type id. A skill whose name IS
    /// this is engine plumbing the game never draws.
    pub placeholder_skill_name: String,
    /// The same for a description. A passive can carry a real name over a
    /// placeholder description (Akumori 266406, the hidden twin of the
    /// visible 266405), so both are needed to tell plumbing from mechanics.
    pub placeholder_skill_description: String,
    /// The same for a champion's name and short name ("Hero {id} name") —
    /// what a boss or an unreleased type carries where no name was written.
    pub placeholder_hero_name: String,
    pub placeholder_hero_short_name: String,
    /// The game's own suffix on a PASSIVE skill's name (`[P]`) — the only
    /// kit-vs-passive tell there is; `BattleSkill` carries no flag.
    pub passive_marker: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    pub app_model_type: String,
    pub app_view_model_type: String,
    /// Namespace roots of a game type's full name (`_typeNamespacesComment`).
    pub type_namespaces: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Launcher {
    /// The arguments that make it start the game at once.
    pub start_args: Vec<String>,
}

/// Battle-engine field map (mode-agnostic; reached via the BattleHUD context).
/// Fixed-point stats decode as `i64 / fixed_scale`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Battle {
    pub dialog: String,
    pub fixed_scale: f64,
    /// Grid a decoded `Fixed` snaps to, as a divisor (10000 = 1e-4) — see the
    /// SSOT's `_decodeGridComment`. Q32.32 lands every value a hair LOW and the
    /// shortfall accumulates over a sum, so an exactly-100% C.RATE sheet reads
    /// 0.99999999743886292 and misses its own `min CR = 1.0` floor.
    pub decode_grid: f64,
    /// Path from a `_type` object to its display name (`Name/DefaultValue`).
    pub name_path: String,
    /// Path from a `_type` object to its explicit SHORT name (verified live:
    /// `HeroType.ShortName` exists) — cards/video use this, panel the full name.
    pub short_name_path: String,
    pub state_path: String,
    pub state: BattleStatePaths,
    /// Manual-battle DRIVER surface on the HUD context (Auto flick, skill
    /// clicks) — validated live, see `_hudComment` in the SSOT.
    pub hud: BattleHud,
    /// The game's own pause screen — see `_pauseComment` in the SSOT.
    pub pause: BattlePause,
    pub hero: BattleHeroFields,
    pub stat_fields: Vec<String>,
    /// Semantic role → engine stat field name (damage-pipeline context
    /// building); `stat_fields` stays the exhaustive read/verify list.
    pub stat_roles: StatRoles,
    /// Kit-vs-granted skill discriminator (id arithmetic) — see the SSOT comment.
    pub skill_kit: SkillKit,
    pub skill: BattleSkillFields,
    pub hero_state: BattleHeroStateFields,
    /// Effect family prefixes whose HP change ticks on someone else's turn
    /// (poison, HP burn, continuous heal) — the move list credits the producer.
    #[serde(default)]
    pub tick_families: TickFamilies,
    /// The result screen's per-champion table (damage dealt, taken, healing).
    pub finish: BattleFinish,
    /// The walker's key for a decoded value-type cell's payload (dictionary
    /// keys); needs the cell decoder on.
    pub dict_cell_value: String,
    /// One Chimera trial's fields (the boss's `challenges` entries).
    pub challenge: ChallengeFields,
    pub effect: BattleEffectFields,
    /// The effect `Category` enum values (buff/debuff colouring).
    pub effect_categories: EffectCategories,
    pub bonus_sources: Vec<String>,
    pub record: BattleRecordFields,
    /// The engine's own per-command results, captured by the plugin's hook
    /// (SSOT `_eventsComment`) — what the move list's exact rows are read from.
    pub events: BattleEventsFields,
    pub setup: BattleSetupFields,
    pub shadow: BattleShadowFields,
    /// Overrides for effect `KindId` display names where the game's label differs
    /// from splitting the enum into words (see `_effectKindComment` in the SSOT).
    /// Kinds not listed here are prettified algorithmically at read time.
    pub effect_kind_names: HashMap<String, String>,
    /// Status effects a unit can carry, by StatusEffectFamily — with the
    /// game's own display names (SSOT `_statusFamiliesComment`). The label
    /// rule reads it in both languages: Rust's `effect_label`, TS `effectLabel`.
    pub status_families: HashMap<String, StatusFamilyDef>,
    /// The family prefix of an effect a gear set grants (SSOT
    /// `_setEffectFamilyPrefixComment`); the display name drops it.
    pub set_effect_family_prefix: String,
    /// Combat math constants verified against live observations (eHP curve,
    /// TM scale) — see `_combatComment` in the SSOT. Consumed by the TS UI;
    /// typed here so the SSOT test keeps the schema honest.
    pub combat: Combat,
    /// Trigger chances the static data does NOT carry (`chance: null` is not
    /// "always fires" — see the SSOT `_effectChanceOverridesComment`;
    /// Helmsmasher 500162 = 0.5 is the user-attested founding entry). Keys
    /// are skill type ids as strings, values fractions; applied over decoded
    /// corpus chances in the optimizer's effect rows and damage folding.
    #[serde(default)]
    pub effect_chance_overrides: HashMap<String, f64>,
    /// The standard buff/debuff catalogue for the Scenario tab's effect
    /// pickers (strengths are user-provided battle numbers — see the SSOT
    /// `_statusEffectsComment`). Side-free entries; a side without a channel
    /// is listed in that picker but not scored yet.
    #[serde(default)]
    pub status_effects: Vec<StatusEffectDef>,
    /// Effect `KindId` → which stat it moves (direction only, no strengths —
    /// values come from the engine's own stat blocks). See the SSOT comment.
    pub stat_effect_kinds: HashMap<String, StatEffectKind>,
    /// The skill-formula vocabulary (typed by the combat crate, which owns the
    /// expression language) — token → semantic slot; see `_formulaComment`.
    pub formula: combat::Vocab,
    /// `BattleHero.Bonuses` field-name suffixes (`{source}{suffix}` pairs).
    pub bonus_suffixes: BonusSuffixes,
    /// The leader-aura source name (the UI renders it apart from the table).
    pub bonus_leader_source: String,
    /// Bonus sources that are a single BattleStats block (percent fractions)
    /// instead of a Flat/Percent pair — e.g. `Arena`.
    pub bonus_percent_blocks: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Combat {
    /// eHP curve: EHP = HP / ((1 − max·(1 − e^(−factor·DEF·(1−ID)/divisor)))·(1 − DR)).
    pub ehp_max_mitigation: f64,
    pub ehp_def_exp_factor: f64,
    pub ehp_def_exp_divisor: f64,
    /// Act threshold = full bar = 100 (engine TM units are display-percent).
    pub turn_meter_max: f64,
    /// Skill fills top out here ("max TM" = 300%); see the SSOT comment.
    pub turn_meter_overfill_cap: f64,
    /// Crit Rate cap (fraction) — OURS, not the game's: the ceiling of a
    /// PROBABILITY. NOT a pre-debuff clamp; that rule was retracted. See
    /// the SSOT comment and `combat-rules.md`.
    pub crit_chance_cap: f64,
    /// Built-in ±spread every hit rolls on final damage (see `_damageVarianceComment`).
    pub damage_variance: f64,
    /// Unavoidable resist floor for non-guaranteed debuffs (plan engine).
    pub debuff_base_resist_chance: f64,
    /// Per-enemy-kind clamp on damage that SCALES ON THE TARGET'S MAX HP, as a
    /// fraction of the target's max HP — the boss "Almighty …" passives. `None`
    /// for a kind means no such passive exists there (see the SSOT comment).
    #[serde(default)]
    pub max_hp_damage_cap: MaxHpDamageCap,
    /// Cap-passive SKILL id (as a string) → the fraction it clamps to — the
    /// exact reading, so a picked boss resolves her OWN cap from her corpus
    /// kit instead of taking the kind default.
    #[serde(default)]
    pub max_hp_damage_cap_skills: std::collections::HashMap<String, f64>,
    /// Cap-passive SKILL id (as a string) → an ABSOLUTE HP clamp, the second
    /// cap shape (SSOT `_maxHpDamageCapFlatComment`). Disjoint from
    /// `max_hp_damage_cap_skills`: a passive clamps to a fraction of the
    /// boss's max HP or to a flat number of HP, never both.
    #[serde(default)]
    pub max_hp_damage_cap_flat_skills: std::collections::HashMap<String, FlatMaxHpCap>,
}

/// An absolute max-HP-damage clamp, in HP. Either one number for every fight
/// (the Demon Lord's 75,000) or a ladder the target's LEVEL selects (the
/// Chimera's 100,000–200,000), transcribing the passive's own `ownersLevel`
/// branches.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlatMaxHpCap {
    /// The clamp when it does not vary with level.
    #[serde(default)]
    pub flat: Option<f64>,
    /// `[maxLevel, cap]` bands, lowest first: the first band whose `maxLevel`
    /// is at least the target's level wins.
    #[serde(default)]
    pub by_level: Vec<(f64, f64)>,
    /// Whether this passive clamps the INITIAL formula value (the multiplier
    /// chain then scales the capped base, so a real hit exceeds the stated
    /// cap) rather than the finished hit. True only for the Chimera, whose
    /// description is the only one that says "Initial incoming damage";
    /// measured live. See the SSOT's `_capsInitialDamageComment`
    /// and docs/reference/data/max-hp-damage-caps.md.
    #[serde(default)]
    pub caps_initial_damage: bool,
}

impl FlatMaxHpCap {
    /// The clamp in HP for a target at `level`. A level past the last band
    /// takes the last band's cap — the game's top tier, not an extrapolation.
    /// `None` only when the entry carries neither shape (a malformed row).
    pub fn at_level(&self, level: Option<f64>) -> Option<f64> {
        if let Some(flat) = self.flat {
            return Some(flat);
        }
        let bands = &self.by_level;
        let last = bands.last().map(|&(_, cap)| cap);
        // No level known: the STRICTEST band, so an unidentified fight is
        // scored as a floor rather than promising damage it may not pay.
        let Some(level) = level else {
            return bands
                .iter()
                .map(|&(_, cap)| cap)
                .fold(None, |at: Option<f64>, cap| Some(at.map_or(cap, |a| a.min(cap))));
        };
        bands.iter().find(|&&(max_level, _)| level <= max_level).map(|&(_, cap)| cap).or(last)
    }
}

/// The max-HP-damage clamp per enemy kind (SSOT `_maxHpDamageCapComment`).
/// Every field is optional: `None` = that kind carries no cap passive, so
/// max-HP damage lands in full.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaxHpDamageCap {
    pub boss: Option<f64>,
    pub wave: Option<f64>,
    pub pvp: Option<f64>,
}

#[derive(Debug, Deserialize)]
pub struct EffectCategories {
    pub buff: String,
    pub debuff: String,
    pub neutral: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatRoles {
    pub max_hp: String,
    pub attack: String,
    pub defence: String,
    pub speed: String,
    pub resistance: String,
    pub accuracy: String,
    pub crit_chance: String,
    pub crit_damage: String,
    pub ignore_defence: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillKit {
    pub hero_id_divisor: i64,
    pub skill_id_divisor: i64,
    /// Inclusive [start, end] id range of mastery skills.
    pub mastery_id_range: (i64, i64),
    /// HALF-OPEN [start, end) id range of a relic's granted sub-skills.
    pub relic_id_range: (i64, i64),
    /// HALF-OPEN [start, end) id range of a blessing's grant skills.
    pub blessing_id_range: (i64, i64),
    /// The digit a Mythical's second-form skill id wears in front of her
    /// first-form id (see [`combat::damage::metamorph_split`]).
    pub metamorph_form_digit: i64,
    /// The Chimera swaps between FOUR bodies mid-fight, and its skill ids
    /// carry the form as a leading digit over one shared skill key:
    /// `form * this + skillKey * skill_id_divisor + slot`. A different
    /// scheme from the Mythical offset above — see the SSOT
    /// `_chimeraFormsComment`, including why a bare leading digit will not
    /// do (a plain champion reaching slot 10 also yields a 7-digit id).
    pub chimera_form_id_factor: i64,
    /// The four forms in order, as the game names them (form 1 first).
    pub chimera_form_names: Vec<String>,
    /// An effect parameter block naming what the skill SPAWNS, and the
    /// fields inside it — see the SSOT `_summonComment`.
    pub summon_params_field: String,
    pub summon_base_type_field: String,
    pub summon_slots_limit_field: String,
    pub summon_level_formula_field: String,
    /// The `LevelFormula` value meaning "take the summoner's level".
    pub summon_owners_level_formula: String,
}

impl SkillKit {
    /// The variant-0 base form of a champion type id: ascension variants
    /// carry their own ids but share the base form's identity.
    pub fn base_type(&self, type_id: i64) -> i64 {
        let div = self.hero_id_divisor.max(1);
        (type_id / div) * div
    }

    /// [`combat::damage::metamorph_split`] with the SSOT's digit.
    pub fn metamorph_split(&self, skill_id: i64) -> (u32, i64) {
        combat::damage::metamorph_split(self.metamorph_form_digit, skill_id)
    }
}

/// Which stat an effect kind moves and in which direction (+1 buff / −1 debuff).
#[derive(Debug, Deserialize)]
pub struct StatEffectKind {
    pub stat: String,
    pub direction: i8,
}

/// One catalogue entry of the Scenario effect pickers (see the SSOT
/// `_statusEffectsComment`). Entries are SIDE-FREE — either picker can carry
/// any of them; `own_channel` / `enemy_channel` name the damage fold when the
/// champion / the enemy carries the effect (`ownStatMult` / `enemyStatMult` /
/// `damageTakenMult` / `ehpTakenMult`, absent = not scored on that side). `icon` is the
/// in-game sprite key (`StatusEffectFamily` — the battle board's icon key);
/// `tiers` in percent (empty = on/off, no strength number); `stat_kind` is
/// the `artifacts.statKinds` id the stat channels multiply; `invert` = the
/// tier subtracts.
/// One carried-effect family — only what its display name needs.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusFamilyDef {
    pub kind: String,
    /// buff / debuff / neutral — the Scenario pickers count it by this.
    pub category: String,
    /// The family's EffectType ids, ascending (weak tier, strong tier).
    pub ids: Vec<i64>,
    /// Magnitudes in percent per id, where known.
    #[serde(default)]
    pub tiers: Option<Vec<f64>>,
    /// In-game names per id, for a family whose stronger tier is its own effect.
    #[serde(default)]
    pub tier_names: Option<Vec<String>>,
    /// The game's own name where it differs from its kind's.
    #[serde(default)]
    pub name: Option<String>,
    /// The sprite, where it is not the kind's — the game names some
    /// families by it (`duel` for both Duel marks).
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusEffectDef {
    pub key: String,
    pub name: String,
    pub kind: String,
    pub icon: String,
    pub tiers: Vec<f64>,
    #[serde(default)]
    pub own_channel: Option<String>,
    #[serde(default)]
    pub enemy_channel: Option<String>,
    #[serde(default)]
    pub stat_kind: Option<i64>,
    #[serde(default)]
    pub invert: bool,
    /// The game's effect KindId where it differs from `icon` (True Fear
    /// rides the Fear2 sprite but IS KindId Fear); `icon` otherwise.
    #[serde(default)]
    pub kind_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct BonusSuffixes {
    pub flat: String,
    pub percent: String,
}

/// The battle record (`BattleProcessor._record`): the complete recorded action
/// sequence, one `BattleCommand` per turn.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleRecordFields {
    pub processor_path: String,
    pub record_field: String,
    /// The accessor of `record_field`, for keeping a held shadow's record.
    pub record_getter: String,
    pub commands_field: String,
    pub skill_command: String,
    pub command: BattleCommandFields,
    pub target: BattleTargetFields,
    pub ticks_field: String,
    pub current_turn_field: String,
    /// The rules the fight ran under — a recording replayed against another
    /// engine version is not the same fight.
    pub engine_version_field: String,
    /// How many RNG draws the engine takes before turn one. A seed without it
    /// starts the sequence in the wrong place.
    pub warmup_random_count_field: String,
}

/// The battle SETUP — the fight's own identity, sibling to the state under the
/// processor's context. This is what the SERVER decided before a turn was
/// taken, which is why the seed and the stage live here rather than on state.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleSetupFields {
    pub path: String,
    pub random_seed: String,
    pub stage_id: String,
    /// Super-raid factor (`BattleMultiplier`: None 1, Double 2, Triple 3) —
    /// cost and reward scale with it.
    pub multiplier: String,
    /// True on a test fight against a clan mate's Siege defence.
    pub friendly: String,
    /// The enemy team's owner (Int64 user id), under `team_path`.
    pub enemy_owner_id: String,
    /// The enemy team's exact power (`TeamSetup.CombatPower`).
    pub enemy_power: String,
    /// The enemy team's setup, where the per-slot server tuning hangs.
    pub team_path: String,
    pub slots_field: String,
    /// The champion in a setup slot (`HeroTypeId` — a setup slot has no
    /// `TypeId`; that is the live hero's field).
    pub slot_hero_type_id: String,
    pub slot_modifiers: SlotModifierFields,
    /// Every champion's build, both sides — the one place an enemy's gear
    /// exists (SSOT `battle.setup._buildComment`).
    pub build: SetupBuildFields,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupBuildFields {
    /// The setup's teams, in the state's team order.
    pub teams: Vec<String>,
    pub inventory_hero_id: String,
    /// The worn pieces (reference elements — safe to index).
    pub pieces: String,
    pub piece_slot: String,
    pub piece_set: String,
    pub piece_rank: String,
    pub piece_rarity: String,
    /// Nullable<int>.
    pub piece_ascend: String,
    /// List<int> — read from the list's own `values`.
    pub masteries: String,
    /// Nullable<int> 0–6, the red stars — the SLOT's, not the BattleHero's
    /// side flag (SSOT `battle.setup._blessingRelicComment`).
    pub ascend_grade: String,
    /// The slot's blessing (a path; absent without one) and its id.
    pub blessing: String,
    pub blessing_id: String,
    /// The slot's worn relic (a path; absent without one) and its fields.
    pub relic: String,
    pub relic_type: String,
    pub relic_rank: String,
    /// RelicRank's member name is this prefix and the number (TS only).
    pub relic_rank_prefix: String,
    pub relic_level: String,
}

/// Server-baked per-enemy tuning: the half of a stage's enemy sheet that is
/// NOT in static data. A stage either carries its own `Modifiers` or the
/// server pre-bakes these instead — never both. Composed exactly as the stage
/// corpus rows are: `own * (1 + percent) + flat`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotModifierFields {
    pub path: String,
    pub percent: String,
    pub flat: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleCommandFields {
    /// `BattleCommandType` — a skipped (stunned) turn has no skill command.
    #[serde(rename = "type")]
    pub kind: String,
    pub user_id: String,
    pub skill_type_id: String,
    pub producer: String,
    pub target: String,
}

/// A SECOND engine instance beside the live fight (`battle._shadowComment`):
/// the types and methods that build one from a clone of the live Setup, feed
/// it commands, and ask the game's own AI for an enemy's move.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleShadowFields {
    pub journal_type: String,
    pub setup_clone: String,
    pub start_battle: String,
    pub default_command: String,
    pub command_type: String,
    pub skill_command_type: String,
    pub skill_command_from_input: String,
    pub skill_command_set_on_cooldown: String,
    pub skill_command_modifiers: String,
    pub random_field: String,
    pub decision_maker_type: String,
    pub decision_maker_field: String,
    pub set_decision_maker: String,
    pub enemy_generator_type: String,
    pub generate_next: String,
    pub context_getter: String,
    pub state_getter: String,
    /// The BattleState as a walker path off a held context.
    pub context_state: String,
    /// The context's statistics property — restored with the state.
    pub statistics: String,
    /// The accessor of `statistics`, called to read the live one.
    pub statistics_getter: String,
    /// What `/graph-clone` copies and shares when a shadow is snapshotted.
    pub snapshot: SnapshotPolicy,
    pub max_turns_getter: String,
    pub turn_action: TurnActionFields,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotPolicy {
    /// Class-name prefixes whose objects are copied.
    pub copy: Vec<String>,
    /// Class names shared although a prefix matches.
    pub share: Vec<String>,
    /// The engine's buffer pools' prefix: copied with the state unless
    /// `battle_shadow::SHARE_POOLS` is set.
    pub pool: String,
    /// The engine's per-hit statistics records: copied with the statistics
    /// unless `battle_shadow::SHARE_TURN_STATISTICS` is set.
    pub turn_statistics: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnActionFields {
    pub skill: String,
    pub producer: String,
    pub target: String,
}

/// The hook's surface: where it is installed, how a captured record is
/// addressed, and the fields of the engine's phase / action results.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleEventsFields {
    pub hook_type: String,
    pub hook_method: String,
    /// Walker root of a captured RESULT list (`@battle-event:SEQ`) and of the
    /// COMMAND it answered (`@battle-event-arg:SEQ`).
    pub root_prefix: String,
    pub command_root_prefix: String,
    pub phase: EventPhaseFields,
    pub skill_info: EventSkillInfoFields,
    pub source: EventSourceFields,
    pub action: EventActionFields,
    pub description: EventDescriptionFields,
    pub payload: EventPayloadFields,
    /// The masteries that fire on a chance and are marked in the move list.
    pub proc_skills: Vec<i64>,
    pub kinds: EventKinds,
    /// The engine's own board after a phase (`phase.snapshot`), as the
    /// recorder reads it off a record's last phase: the board the next turn
    /// starts on.
    pub snapshot: EventSnapshotFields,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventSnapshotFields {
    pub active_hero_id: String,
    pub first_team: String,
    pub second_team: String,
    pub hero: EventSnapshotHeroFields,
    pub effect: EventSnapshotEffectFields,
    pub skill: EventSnapshotSkillFields,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventSnapshotSkillFields {
    /// The SkillType record one hop down; its id is `static_data.id_field`.
    #[serde(rename = "type")]
    pub kind: String,
    pub hero_skill: String,
    pub cooldown: String,
    pub max_cooldown: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventSnapshotHeroFields {
    pub id: String,
    pub owner_id: String,
    pub health: String,
    pub damage_taken: String,
    pub destroyed_health: String,
    pub stamina: String,
    pub turn_count: String,
    pub dead: String,
    pub stats: String,
    pub applied_effects: String,
    pub skills: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventSnapshotEffectFields {
    pub type_id: String,
    pub turn_left: String,
    pub shield_value: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventPhaseFields {
    pub result_type: String,
    pub turn: String,
    pub round: String,
    pub skill_info: String,
    pub actions: String,
    pub snapshot: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventSkillInfoFields {
    pub producer: String,
    pub skill: String,
    pub target: String,
    pub source: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventSourceFields {
    #[serde(rename = "type")]
    pub kind: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventActionFields {
    pub target: String,
    pub result_type: String,
    pub result: String,
    /// The APPLIED result on the same action (`optionalResultType` names its
    /// kind) — a heal's overheal lives only here.
    pub optional_result: String,
    pub effect_applied: String,
    pub apply_fail_reason: String,
    pub description: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventDescriptionFields {
    pub effect: String,
    pub producer: String,
    pub skill: String,
    /// The STATUS an apply-effect action placed sits one level under the
    /// skill effect: `effect/statusParams/statusInfos/#0`, whose
    /// `statusTypeId` is the type id the board keys effects on.
    pub status_params: String,
    pub status_infos: String,
    pub status_type_id: String,
    pub status_duration: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventPayloadFields {
    pub damage_value: String,
    pub hit_type: String,
    pub lethal: String,
    pub heal_value: String,
    /// The part of a heal that found no missing HP (the applied result).
    pub heal_excess: String,
    pub stamina_value: String,
    pub counter_id: String,
    pub counter_new: String,
    /// The stat block of a stats change, one hop under its result.
    pub stats_difference: String,
    pub from_team_attack: String,
}

/// The enum members the reader branches on (values read live; see the SSOT).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventKinds {
    pub phase: EventPhaseKinds,
    pub action: EventActionKinds,
    pub command_type: EventCommandKinds,
    pub hit_type: EventHitKinds,
    pub apply_fail_reason: EventFailKinds,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventHitKinds {
    pub critical: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventPhaseKinds {
    pub apply_skill: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventActionKinds {
    pub activate_skill: i64,
    pub hero_dead: i64,
    pub hero_revived: i64,
    pub applied_effect: i64,
    pub unapplied_effect: i64,
    pub stamina_change: i64,
    pub calculated_damage: i64,
    pub calculated_heal: i64,
    pub stats_change: i64,
    pub change_defence_modifier: i64,
    pub change_hero_counter: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventCommandKinds {
    pub skill: i64,
    pub skip_turn: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventFailKinds {
    pub none: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleTargetFields {
    pub player_id: String,
    pub hero_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleStatePaths {
    pub teams: Vec<String>,
    pub heroes_field: String,
    pub is_player_team_first: String,
    pub current_round: String,
    pub current_turn: String,
    pub battle_finished: String,
    /// The engine's verdict once the fight is over (a `FinishBattleInfo`,
    /// null before) and its winner's owner id.
    pub finish_info: String,
    pub finish_winner: String,
    /// The unit whose turn it is right now (a `BattleHero` reference).
    pub active_hero: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattlePause {
    pub dialog: String,
    pub turns_left_warning: String,
    pub resume: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleHud {
    /// The HUD's own `State` object (NOT the engine state at `state_path`).
    pub state_path: String,
    pub is_auto_battle: String,
    pub waiting_for_input: String,
    pub turns_path: String,
    pub current_turns: String,
    pub active_skills_path: String,
    pub skill_type_id: String,
    pub skill_selected: String,
    /// `ContextProperty<T>` value-type reads: the `_value` on the property's own dump.
    pub property_value: String,
    /// Path to the `ClientBattleMode` driver object (see `_modeComment`).
    pub mode_path: String,
    /// Path to the `ClientCommandGenerator` — the manual-cast API that really
    /// produces commands (see `_generatorComment`).
    pub generator_path: String,
    pub generator_selected_skill: String,
    pub generator_waiting: String,
    /// The generator's "a command sent now is taken" getter (see
    /// `_generatorCanHandleComment`).
    pub generator_can_handle: String,
    /// A skill item's `SkillData` (see `_skillDataComment`).
    pub skill_data: String,
    /// `SkillData`'s turns until the skill is ready again.
    pub skill_data_cooldown: String,
    /// `SkillData`'s "cannot be pressed now" (`_skillDataBlockedComment`).
    pub skill_data_blocked: String,
    pub methods: BattleHudMethods,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleHudMethods {
    pub change_mode: String,
    /// `TrySelectSkill(SkillData)` on the HUD root — the tap on a skill; its
    /// bool is the game taking it (see `_castComment`).
    pub try_select_skill: String,
    /// `TrySelectTarget(heroId)` on `mode_path` — the tap on a target, which
    /// IS the cast once a skill is selected.
    pub try_select_target: String,
    /// `GetAcceptableTargets(SkillData)` on `ClientBattleMode` — the game's
    /// own legal targets for a skill (see `_acceptableTargetsComment`).
    pub acceptable_targets: String,
    pub skip_turn: String,
    /// `GiveUp()` — zero-arg, on `ClientBattleMode` (`mode_path`): ends the
    /// running fight for the whole team (the plan tree's END skill priority).
    pub give_up: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleHeroFields {
    /// The static `HeroType` field (`_type`), whose `Name` gives the champion name.
    #[serde(rename = "type")]
    pub type_ref: String,
    pub type_id: String,
    /// The battle-instance id (`<Id>`) — matches `ActiveHero` for turn tracking.
    pub id: String,
    /// The ROSTER instance id (`InventoryHeroId`) — joins straight to
    /// `/champions` `id`, and the one field that tells two copies of one
    /// champion apart. `id` above is the board slot; `owner_id` is the
    /// account, the same for every ally.
    pub inventory_hero_id: String,
    pub level: String,
    pub grade: String,
    pub ascension: String,
    pub owner_id: String,
    pub health: String,
    pub damage_taken: String,
    /// Max-HP destruction (`<DestroyedHealth>`): effective max = Health stat
    /// − this, clamped to current HP. 0 when absent.
    pub destroyed_health: String,
    pub stamina: String,
    pub stats: String,
    /// The pre-bonus stat block (`BaseStats`) — the Live-stats toggle's "off" side.
    pub stats_base: String,
    /// The champion's OWN sheet, before the fight tunes it. `stats_base` is
    /// already composed, so on a server-tuned stage the two differ by exactly
    /// the setup's per-slot modifiers — which is what verifies a capture.
    pub stats_pure: String,
    pub skills: String,
    /// The engine's kit-only skill list (`_heroSkills`) — the EXACT kit.
    pub kit_skills: String,
    pub hero_state: String,
    pub bonuses: String,
    /// The unit's composite per-effect stat-delta holder, and the dictionary
    /// inside it (BACKLOG A11). Read with the cell decoder on
    /// (`context_inspect_decoded`) — the values are value-type structs.
    pub stat_impact: String,
    pub stat_impact_dict: String,
    pub relic_type: String,
    /// Turns THIS unit has taken — not the battle-wide `state.current_turn`,
    /// which counts every unit on both teams.
    pub turn_count: String,
    /// The Chimera trials dictionary, populated on the BOSS hero only.
    pub challenges: String,
    /// The unit's skill counters, `Dictionary<Int32, Fixed>`; null = none.
    pub counters: String,
    /// The points destroyed of each stat in this round (a stat block).
    pub destroyed_stats: String,
    pub empower_level: String,
    /// The equipped blessing's id, a nullable.
    pub blessing_id: String,
}

/// One Chimera trial (`Challenge`), reached per entry as `challenges` + `/#N`.
/// A reference type, so the `#N` element hop reads it — the cell decoder only
/// handles value types.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChallengeFields {
    pub is_started: String,
    pub target_progress: String,
    pub current_progress: String,
    pub counter_limit: String,
    pub current_counter: String,
    pub based_on_damage: String,
    pub completed_on_turn: String,
    /// The localization key of a trial's wording, `{id}` the trial id.
    pub description_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleSkillFields {
    #[serde(rename = "type")]
    pub type_ref: String,
    pub type_id: String,
    pub cooldown: String,
    pub max_cooldown: String,
    pub level: String,
    pub rank: String,
    pub priority: String,
    pub is_starter: String,
    pub disabled: String,
    /// A secret skill the game has not unlocked yet — not on the HUD's bar,
    /// not castable (`battle.skill._isHiddenSecretSkillComment`).
    pub is_hidden_secret_skill: String,
    /// The KIT discriminator on a live skill (`battle.skill._isHeroSkillComment`).
    pub is_hero_skill: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleFinish {
    /// How a finish dialog is RECOGNISED: an open view whose CONTEXT starts
    /// with `context_prefix` and ends with `context_suffix`. A cheap
    /// prefilter over the 21 `BattleFinish*DialogContext` classes, never the
    /// proof — [`is_finish_context`] narrows, the `result_type_path` probe
    /// decides. Matching by SHAPE rather than by a list of names is what
    /// makes a mode we have never visited work on first contact; the list it
    /// replaced reported every unlisted mode's win as a loss.
    pub context_prefix: String,
    pub context_suffix: String,
    /// The dialog's own verdict. THE outcome, for EVERY mode: the recorder's
    /// last snapshot is taken before the killing blow (reads stop when
    /// `BattleFinished` flips), so judging a win from the board reports every
    /// win as a loss. The dungeon runner reads these too — one home.
    pub result_type_path: String,
    /// The opponent's name on a PvP result screen; a PvE dialog has none.
    pub enemy_name_path: String,
    pub won_result_type: i64,
    pub lost_result_type: i64,
    /// The per-champion row list, by mode — the one field genuinely spelled
    /// per mode. Probed in order, first that answers wins. May legitimately
    /// miss a mode: an unknown spelling costs the STATS TABLE only, never the
    /// verdict, which is read before it and does not depend on it.
    pub heroes_stats: Vec<String>,
    pub row: BattleFinishRow,
    /// A stat context's absolute-value property, and a property's value field.
    pub absolute_value: String,
    pub value: String,
    pub avatar: BattleFinishAvatar,
    /// A quick battle's result overlay (SSOT `battle.finish._quickOverlayComment`).
    pub quick_overlay: QuickOverlay,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickOverlay {
    pub context_prefix: String,
    pub context_suffix: String,
    pub result_ready: String,
    pub read_value: String,
    pub discard_allowed: String,
    pub close: String,
}

impl QuickOverlay {
    /// Does this view's context NAME look like a quick battle's result overlay?
    pub fn is_overlay_context(&self, context: &str) -> bool {
        context.starts_with(&self.context_prefix) && context.ends_with(&self.context_suffix)
    }
}

impl BattleFinish {
    /// Does this view's context NAME look like a finish dialog's?
    ///
    /// The prefilter only: it says "worth probing", not "this is the finish
    /// dialog". Callers confirm by reading `result_type_path`, so a context
    /// that merely looks the part costs one read and is dropped.
    pub fn is_finish_context(&self, context: &str) -> bool {
        context.starts_with(&self.context_prefix) && context.ends_with(&self.context_suffix)
    }

    /// A `_battleResultType` reading as a verdict, or `None` where the enum
    /// read back as a value the SSOT does not name (including the `-1` an
    /// unreadable property leaves) — an honest unknown, never a default
    /// "lost".
    ///
    /// One place, because the archive recorder and the dungeon runner both
    /// ask; two copies would be two answers the day a third outcome appears.
    pub fn won_from(&self, result_type: i64) -> Option<bool> {
        if result_type == self.won_result_type {
            Some(true)
        } else if result_type == self.lost_result_type {
            Some(false)
        } else {
            None
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleFinishRow {
    pub attack: String,
    pub defence: String,
    pub heal: String,
    pub dead: String,
    pub avatar: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleFinishAvatar {
    pub entity_id: String,
    pub base_type_id: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TickFamilies {
    pub damage: Vec<String>,
    pub heal: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleHeroStateFields {
    pub applied_effects: String,
    /// The status flag meaning "this unit is dead" (outcome inference + UI).
    pub dead_flag: String,
    /// The flag a Hydra sets on a champion it has eaten.
    pub devoured_flag: String,
    /// The effect families that guard a side from an enemy skill's aim (see
    /// `_targetGuardComment`).
    pub taunt_family: String,
    pub veil_family: String,
    /// The effect kinds of a Hydra head's devour, marked to eaten.
    pub devour_kinds: Vec<String>,
    /// The flag Block Active Skills sets on the hero (the skills' own
    /// disabled flags stay off) — folded into the kit by the unit read.
    pub active_skills_blocked_flag: String,
    /// Flags that mean "cannot act" (crowd control) — the UI's CC marker.
    pub cc_flags: Vec<String>,
    pub flags: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleEffectFields {
    pub type_id: String,
    pub turn_left: String,
    pub lifetime: String,
    pub producer_id: String,
    pub skill_type_id: String,
    pub apply_turn: String,
    /// Remaining shield strength on shield-type effects — a `Nullable<Fixed>`,
    /// so read `nullable_value` on its dump entry (see `_effectComment`).
    pub shield_value: String,
    /// Applied Ignore-DEF value (`Nullable<Fixed>`), e.g. from a relic/passive.
    pub ignore_def_value: String,
    /// Stack/use counter some buffs show INSTEAD of a turn timer (see the
    /// `_counterComment` in the SSOT).
    pub counter: String,
    pub initial_counter: String,
    /// The effect's `Protection` object — null unless it is protected (see
    /// `_protectionComment`) — and its two fields.
    pub protection: String,
    pub protection_mode: String,
    pub protection_chance: String,
    /// The `ProtectionMode` enum's names, indexed by value.
    pub protection_modes: Vec<String>,
    /// Dump keys the walker emits for a `Nullable<T>` field.
    pub nullable_has: String,
    pub nullable_value: String,
    pub nullable_value_type: String,
    /// The engine's fixed-point value-type name (needs `fixed_scale` division).
    pub fixed_type: String,
}

/// Dungeon run surface — dialog names, the stage list, the champion picker and
/// the start/finish methods. Two ways to field a squad: the game's OWN picker
/// (zero-arg cursor commands — fills with whatever is available, cannot aim),
/// or `methods.startBattleWith`, which takes the hero ids outright and is the
/// only route to a NAMED team. See the SSOT `_comment` for the validated
/// cursor recipe and `_startBattleWithComment` for the id-array one.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dungeon {
    pub dialogs: DungeonDialogs,
    pub contexts: HashMap<String, String>,
    pub stages_path: String,
    pub stage_row: DungeonStageRow,
    pub picking: DungeonPicking,
    pub squad: DungeonSquad,
    pub battle_button_enabled_path: String,
    /// `get_Value()` — reads any of the MVVM `*Property` wrappers.
    pub property_read_method: String,
    pub methods: HashMap<String, String>,
    pub confirm: DungeonConfirm,
    pub finish: DungeonFinish,
    pub overlays: DungeonOverlays,
}

/// An overlay that can ride on a result screen, and how it is dismissed.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DungeonOverlays {
    pub level_up: String,
    pub close_method: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DungeonDialogs {
    pub list: String,
    pub heroes_selection: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DungeonStageRow {
    pub click: String,
    pub id: String,
    pub earned_stars: String,
    pub passed: String,
}

/// The champion picker's zero-arg cursor commands and the selection readback.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DungeonPicking {
    pub path: String,
    pub add: String,
    pub move_right: String,
    pub move_left: String,
    pub selected_ids_path: String,
    pub squad_completed: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DungeonSquad {
    pub path: String,
    pub slots_path: String,
    pub slot_hero_id: String,
    pub size_path: String,
}

/// Optional pre-battle confirmation overlay (e.g. "no Aura champion").
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DungeonConfirm {
    pub no_aura: String,
    pub continue_method: String,
    pub cancel_method: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DungeonFinish {
    /// What the DUNGEON's finish dialog adds on top of [`BattleFinish`], which
    /// owns the dialog list, the `_battleResultType` path and the won/lost
    /// enum for every mode.
    pub stars_path: String,
    pub max_turns_reached_path: String,
    pub property_value: String,
    /// The result screen's own "fight again" press — see the SSOT's
    /// `dungeon.finish._restartComment`.
    pub restart: String,
    pub quick_restart: String,
    pub next_stage: String,
    /// The press that makes the game COUNT a result it lets you refuse —
    /// Hydra's and Chimera's "Save result", which spends the key. A result
    /// screen without it has nothing to accept (SSOT `_acceptComment`).
    pub accept: String,
    /// The BoolProperty that turns true once an accept has landed.
    pub ready_to_exit_path: String,
    pub close: String,
}

/// What a battle costs and when — static data, so it is known before
/// anything is opened (SSOT `price._comment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceSurface {
    pub stage_path: String,
    /// Paid when a battle starts.
    pub start_price: String,
    /// Paid for the FIRST win of a stage.
    pub first_win_price: String,
    /// Paid for every later win.
    pub finish_price: String,
    pub only_on_win: String,
    /// A `Resources`' dictionary and its count — more entries than named
    /// members means a price the static read cannot open.
    pub raw_values: String,
    pub raw_count: String,
    pub super_raid_factor: f64,
    /// Resources a win-only start price takes at every start all the same
    /// (the Iron Twins' energy).
    pub spent_anyway: Vec<String>,
}

/// The open picker's own price rows (SSOT `heroesSelection._priceComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickerPrice {
    /// The price context itself; `list_path` is under it.
    pub path: String,
    pub list_path: String,
    pub icon_path: String,
    pub count_path: String,
    pub getter: String,
}

/// Every mode's champion picker. They differ only in dialog name: all take the
/// squad through `StartBattle(Int32[])` (hero INSTANCE ids) and read the
/// current picks back with `SelectedHeroIds()`. Acting on "whatever fight is
/// open" means probing `dialogs` and using the one that answers.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroesSelection {
    /// Mode key → dialog name — the pickers SEEN, for messages and
    /// rehearsals. Not a gate: the open one is found by `dialog_suffixes`.
    pub dialogs: HashMap<String, String>,
    /// Every mode's picker view is named `[DV] <Mode>HeroesSelectionDialog`,
    /// the Siege's `[DV] SiegeBattleSelectionDialog`; these are the tails,
    /// matched against the game's own open-view list.
    pub dialog_suffixes: Vec<String>,
    pub price: PickerPrice,
    pub start_battle_with: String,
    /// The picker's own start button — how a QUICK battle is started
    /// (SSOT `heroesSelection._startClickComment`).
    pub start_click: String,
    pub selected_hero_ids: String,
    /// `get_StageId()` — where the open picker's fight is, as the game's own
    /// stage id. The region is derived FROM it; the context's own
    /// `get_RegionTypeId`/`get_AreaTypeId` are opaque enum boxes (see the
    /// SSOT's `_stageIdComment`).
    pub stage_id: String,
    pub auto_battle: AutoBattleCheckbox,
    pub quick_battle: QuickBattleCheckbox,
    /// "Super Raids" — one fight at double cost for double loot. A toggle on
    /// a child context rather than a checkbox; see the SSOT's
    /// `heroesSelection._superRaidComment`.
    pub super_raid: SuperRaidToggle,
    /// The remaining play-itself boxes, whose reader/setter names differ from
    /// the two above (auto-climb, and pickers spelling a box `SetSelected`).
    /// Cleared best-effort: a picker that lacks one is the normal case.
    pub unattended: Vec<UnattendedCheckbox>,
    pub saved_team_warning: SavedTeamWarning,
    /// The picker's Vault / reserve include boxes — a champion in either is
    /// not on the picker, and not fieldable, until her box is ticked. See the
    /// SSOT's `_vaultFilterComment`.
    pub vault_filter: VaultFilter,
    /// AIMED picking — a row addressed by the account hero id it carries, so a
    /// CHOSEN squad can be fielded without starting the fight. The blind
    /// cursor walk (`dungeon.picking`) remains the way to fill a squad with
    /// whatever is available. See the SSOT's `_pickingComment`.
    pub picking: NamedPicking,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultFilter {
    pub path: String,
    /// Zero-arg: a snapshot of the filter, written and handed back to `set`.
    pub selection_state: String,
    pub set: String,
    pub include_master_vault: String,
    pub include_reserve_vault: String,
}

/// The picker's own hero list, row by row. Rows carry the account hero id, so
/// a row is addressed directly rather than walked to.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamedPicking {
    /// The row list — `#i` indexes it.
    pub rows: String,
    /// The two id numbers are value-type FIELDS on the avatar, read out of a
    /// dump of this path: the walker refuses to descend into a primitive.
    pub row_avatar_path: String,
    pub row_hero_id_field: String,
    /// The grade-free champion type, beside the hero id.
    pub row_hero_type_id_field: String,
    pub row_state_field: String,
    /// A TOGGLE: on a row already `selected` it REMOVES that champion, which
    /// is also how a full squad is emptied one slot at a time.
    pub row_toggle: String,
    /// Row state by name. TYPED, not a map: the one state the code acts on is
    /// a required field, so a key renamed in the SSOT fails the LOAD instead
    /// of falling back to a number typed here — on the path that writes into
    /// a live account. The other states stay in the JSON as documentation.
    pub states: PickStates,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickStates {
    /// The row can go in: nothing keeps the champion out.
    pub idle: i64,
    /// The row stands in the squad; pressing it takes the champion OUT.
    pub selected: i64,
}

/// One "would play the fight for us" checkbox, named with its own accessors
/// because the pickers do not agree on them. See the SSOT's
/// `heroesSelection._unattendedComment`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnattendedCheckbox {
    pub path: String,
    pub read: String,
    pub set: String,
    /// Which fight switch this box IS — `auto`, `climb` — so it is set to
    /// what the team says; a box with no role is cleared. See the SSOT's
    /// `heroesSelection._switchesComment`.
    #[serde(default)]
    pub role: String,
}

/// The modal a squad loaded from a Saved Team raises on its FIRST edit.
///
/// While it is up the picker blocks every hero click, so a fill loop that does
/// not answer it burns its whole step budget and reports a squad it could not
/// fill. `needs_warning` is the picker's own predicate, asked before an edit;
/// pressing the confirm button applies the edit and unlinks the squad, after
/// which no further edit in that picker session raises it. Dismissing instead
/// DISCARDS the edit — the difference between the two is the whole point.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTeamWarning {
    pub squad_path: String,
    pub needs_warning: String,
    /// A role in `ui.messageBox.labels`, not a literal label.
    pub proceed_label: String,
}

/// "Start on Auto" — the fight runs itself. `set` takes a plain bool.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoBattleCheckbox {
    pub path: String,
    pub set: String,
    pub read: String,
}

/// "Quick Battle" — resolves instantly with NO battle scene, so it must stay
/// off whenever telemetry is wanted. Its `Set` needs a `UserReadGuard`, which is
/// constructible (the bridge's `new:` arg spec); the zero-arg
/// toggle plus readback predates that and still works.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickBattleCheckbox {
    pub path: String,
    pub toggle: String,
    pub read: String,
    pub feature_enabled: String,
}

/// The Super Raids box: `toggle` flips it (a TOGGLE, verified by reading the
/// picker root's `multiplier_field` back — on when above `none_multiplier`),
/// and `can_toggle` is asked first — the game refuses on an unpassed stage
/// or without the energy.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SuperRaidToggle {
    pub path: String,
    pub toggle: String,
    pub can_toggle: String,
    /// A plain enum FIELD on the picker's root context, read off its dump.
    pub multiplier_field: String,
    pub none_multiplier: i64,
}

/// The three clan-boss modes and their difficulty ladders. Navigation itself
/// lives in `navigation.transitions.targets` — a boss names the KEY there, so
/// the transition classes stay declared exactly once.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClanBoss {
    pub bosses: HashMap<String, ClanBossEntry>,
    /// Difficulty -> the champions who fought the Hydra this rotation; one
    /// list locks a champion on every difficulty (`_hydraUsedHeroesComment`).
    pub hydra_used_heroes: String,
    pub enemies_dialog: String,
    pub screen: ClanBossScreen,
}

/// The boss screen's difficulty rows and its start button (SSOT
/// `clanBoss.screen`): how a tier is picked before the champion picker opens.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClanBossScreen {
    pub battle_path: String,
    /// Which boss the open screen shows (`bosses[].enemy_type`), and the
    /// dialog's own close — a screen left open for another boss stays on it.
    pub enemy_type: String,
    pub close: String,
    pub rows_path: String,
    pub row_id: String,
    pub row_click: String,
    pub start: String,
}

/// One difficulty tier: `name` is what the user sees, `value` the member of
/// THIS BOSS'S OWN enum that a battle command takes. The value is meaningless
/// outside its boss — the three enums number differently (see the SSOT's
/// `_difficultyComment`), so never carry one across bosses.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClanBossDifficulty {
    pub name: String,
    pub value: i64,
}

/// One boss. The tier table is per boss because the game's is: each has its
/// own difficulty enum, and they agree on neither the set of tiers nor their
/// numbering.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClanBossEntry {
    pub label: String,
    /// Key into `navigation.transitions.targets`.
    pub transition: String,
    /// This boss's member of the boss screen's enemy-type enum
    /// (`clanBoss.screen.enemyTypeEnum`) — what an open screen reports.
    pub enemy_type: i64,
    /// The fully-qualified il2cpp enum this boss's tiers belong to.
    pub difficulty_enum: String,
    /// Static path of this boss's price (a `Resources`), and when the game
    /// takes it: `accept` or `finish` (SSOT `price._comment`).
    pub price: String,
    pub charged: Charged,
    pub difficulties: HashMap<String, ClanBossDifficulty>,
}

/// WHEN the game takes a battle's price (docs/battle-runs.md, "Five cost
/// rules"): at the `start` of every try, only for a `win`, only for an
/// `accept`ed result (retries are free), or at the `finish` of every battle,
/// win or lose (only closing the game keeps it). One spelling for the SSOT,
/// the backend and the UI's `PlaceCost["charged"]`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Charged {
    Start,
    Win,
    Accept,
    Finish,
}

impl ClanBossEntry {
    /// One of this boss's tiers, by the game's own `DifficultyId` name — the
    /// twin of the TS `tierOf` (`src/gameSurface.ts`). The SSOT, the corpus
    /// and every picked place spell a tier the same way (SSOT
    /// `clanBoss._keyComment`), so the lookup is exact.
    pub fn tier(&self, difficulty: &str) -> Option<&ClanBossDifficulty> {
        self.difficulties.get(difficulty)
    }
}

/// Screen navigation via the static `Open*` methods of the game's transition
/// view-model. `targets` maps a screen key → its method; dungeons take a
/// region id. Screens the game moved off dedicated `Open*` methods live in
/// `destinations` instead and route through the generic
/// `Transitions.Perform(Destination)` entry point.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Navigation {
    pub transition_type: String,
    pub targets: HashMap<String, String>,
    /// The per-destination transition classes — the preferred navigation
    /// surface, and the only route to screens with no static `Open*`.
    pub transitions: Transitions,
    #[serde(default)]
    pub destinations: HashMap<String, Destination>,
    pub generic_transition: GenericTransition,
    pub dungeon_method: String,
    pub dungeon_regions: HashMap<String, i64>,
    /// Regions whose door is NOT `dungeon_method` — see `stage_transition`.
    #[serde(default)]
    pub stage_routed_regions: Vec<String>,
    pub stage_transition: StageTransition,
}

/// One small class per destination, each zero-arg constructible with an
/// `Action(QuestCompletion)` that performs the navigation — driven through
/// the bridge's `/call-new`. The gating predicates alongside them take a
/// `UserReadGuard`, constructible via the bridge's `new:`
/// arg spec — `new:Client.Model.Guard.UserReadGuard(p:;n:;i:0)` — so
/// `CouldOpen`/`RequiredLevel` are readable per mode (`GameLink::gate`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transitions {
    pub namespace: String,
    pub action_method: String,
    pub gating: TransitionGating,
    /// The guard type the gating predicates take.
    pub guard_type: String,
    /// Screen key → class name (unqualified; prefix with `namespace`).
    pub targets: HashMap<String, String>,
}

/// A transition's gating predicates, each taking a `UserReadGuard`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransitionGating {
    /// Whether the account may open it now: its level AND, for a clan mode,
    /// its clan (Hydra answers false outside a clan).
    pub could_open: String,
    pub required_level: String,
}

/// How a stage-routed region is opened: construct
/// `transitions.targets[target]`, set `stage_field` to the Stage object at
/// `stage_path`.`<stageId>`, then run the action. See
/// `_stageTransitionComment` in the SSOT for why these regions cannot use
/// `OpenDungeonOfType`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageTransition {
    /// Key into `transitions.targets`.
    pub target: String,
    /// The property set on the constructed transition.
    pub stage_field: String,
    /// App-model path the stage id is appended to.
    pub stage_path: String,
}

/// The generic screen-transition entry point: `Perform(Destination)` is an
/// INSTANCE method on the object stored in `host_type`'s static
/// `static_path` member, driven through the bridge's `/type-call`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenericTransition {
    #[serde(rename = "type")]
    pub type_name: String,
    pub method: String,
    pub host_type: String,
    pub static_path: String,
    pub destination_type: String,
}

/// One `Destination` enum member a screen key maps to — the name is what the
/// truth verifier checks against the live enum, the value is what `Perform`
/// is invoked with.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Destination {
    pub name: String,
    pub value: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Leveling {
    pub hero_experience_field: String,
    /// App model: XP from a level to the next, keyed rank × `xp_table_key_rank` + level.
    pub xp_table_path: String,
    pub xp_table_key_rank: i64,
    /// App model, keyed by the rank REACHED as `grade_prefix` + rank.
    pub rank_materials_path: String,
    pub rank_silver_path: String,
    /// The rank-up write (SSOT `_rankUpComment`).
    pub rank_up: RankUpSurface,
    pub brew_up: BrewUpSurface,
    pub feed: FeedSurface,
    /// The ascension write and its cost (SSOT `_ascendComment`).
    pub ascend: AscendSurface,
    pub grade_prefix: String,
    /// Chicken item per rank it stands in for ("2".."5").
    pub chicken_items: std::collections::BTreeMap<String, String>,
    /// Brew item per affinity.
    pub brew_items: std::collections::BTreeMap<String, String>,
    pub xp_barrel_item: String,
    /// A champion's mastery scrolls (SSOT `_masteryScrollsComment`).
    pub mastery_scrolls: MasteryScrolls,
    pub effects_path: String,
    pub effect_type_field: String,
    pub effect_power_field: String,
    pub effect_finish_field: String,
    pub xp_boost_effect: String,
    /// The forge pass's XP boost, read beside the item boost.
    pub pass_xp_boost_effect: String,
    pub fusion: FusionSurface,
    pub guardians: GuardiansSurface,
    pub stage_xp_field: String,
    pub stage_team_size_field: String,
    pub energy_member: String,
    pub events: EventsSurface,
}

/// The `leveling.masteryScrolls` block: the two count dictionaries on a
/// champion's mastery record, and how many of each kind every mastery takes.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MasteryScrolls {
    pub held: String,
    pub spent: String,
    pub all: std::collections::BTreeMap<String, i64>,
}

/// The `leveling.rankUp` block: the rank-up command, its request and how
/// its item list is built (SSOT `_rankUpComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankUpSurface {
    pub command: String,
    pub dto: String,
    pub items_field: String,
    pub deactivate_field: String,
    pub item_dto: String,
    pub item_list_type: String,
    pub item_array_type: String,
    pub target_field: String,
    pub materials_field: String,
    pub chickens_field: String,
}

/// The `leveling.brewUp` block (SSOT `_brewUpComment`): the brew level-up
/// write and what one brew gives.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrewUpSurface {
    pub command: String,
    pub inner_dict_type: String,
    pub outer_dict_type: String,
    pub item_data_path: String,
    pub level_up_data_field: String,
    pub xp_field: String,
    pub own_xp_field: String,
    pub element_field: String,
    pub hero_type_field: String,
    pub affinity_field: String,
    pub price_field: String,
    pub price_silver_field: String,
}

/// The `leveling.ascend` block (SSOT `_ascendComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AscendSurface {
    pub command: String,
    /// On a hero TYPE variant: what ascending from it to the next costs.
    pub materials_field: String,
    /// False until the command was driven live once: nothing is sent.
    pub driven: bool,
}

/// The `leveling.feed` block (SSOT `_feedComment`): champions fed for XP.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedSurface {
    pub command: String,
    /// The XP one food champion gives, keyed like `xp_table_path`.
    pub xp_table_path: String,
    /// The silver per food champion, by the food's rank.
    pub price_path: String,
    /// The most food champions one command names.
    pub most: usize,
}

/// The `leveling.fusion` block (SSOT `_fusionComment`): the fusion recipes
/// and the champions each eats.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FusionSurface {
    pub recipes_path: String,
    pub output_field: String,
    pub output_grade_field: String,
    pub usage_limit_field: String,
    pub materials_field: String,
    pub material_type_field: String,
    pub material_grade_field: String,
    pub material_level_field: String,
}

/// The `leveling.guardians` block (SSOT `_guardiansComment`): the faction
/// guardian slots, whose open ones hold roster champions.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardiansSurface {
    pub slots_path: String,
    pub by_rarity_field: String,
    pub first_field: String,
    pub second_field: String,
    pub consumed_field: String,
}

/// The `leveling.events` block (SSOT `_eventsComment`). The plugin walks the
/// rules and milestones itself; the app reads these to join the rest.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventsSurface {
    pub list_path: String,
    pub data_json: EventsDataJson,
    pub id_field: String,
    pub state_field: String,
    pub running_state: String,
    pub level_up_action: String,
    pub rank_up_action: String,
    /// Pays per level a piece of gear reaches.
    pub gear_upgrade_action: String,
    /// Pays per piece of gear the account gets, wherever it drops.
    pub gear_collect_action: String,
    /// The battle actions a farm's place can score in (a win, a drop, the
    /// turns of a turn-attack fight, a campaign battle).
    pub dungeon_battle_action: String,
    pub dungeon_reward_action: String,
    pub dungeon_turn_action: String,
    pub story_battle_action: String,
    /// A turn-attack rule pays by this condition, its `Points` read 0.
    pub turn_rule_field: String,
    pub interface_settings_field: String,
    pub title_helper_type: String,
    pub title_method: String,
    pub state_prototype_field: String,
    pub state_points_field: String,
}

/// The server's event JSON: `events[]` each with its `id` and `dates.end`.
#[derive(Debug, Deserialize)]
pub struct EventsDataJson {
    pub events: String,
    pub id: String,
    pub dates: String,
    pub start: String,
    pub end: String,
}

/// The game's summon rules (static data) and the server events that stand
/// in for them for a while (`_summonsComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SummonsSurface {
    /// App-model list: one shard kind each, its id and its drop rules.
    pub rules_path: String,
    pub kind_field: String,
    pub rules_field: String,
    /// One drop rule: the rarity, its chance, and its Mercy (step, from).
    pub rarity_field: String,
    pub chance_field: String,
    pub step_field: String,
    pub from_field: String,
    /// The lowest rarity a kind counts without Mercy (`_countFromComment`).
    pub count_from: String,
    /// The game's own text on how Mercy counts.
    pub mercy_text_key: String,
    /// Session list of server events; a shard event carries its own rules.
    pub events_path: String,
    pub event_kind_field: String,
    pub shard_event_kind: String,
    pub event_name_field: String,
    pub event_shards_field: String,
    pub event_shard_kind_field: String,
    pub event_from_field: String,
    pub event_to_field: String,
    /// Cursed Remnants: a resource that summons, with its counter in the game.
    pub remnant: RemnantSurface,
    /// Prism Crystals: the limited summon, with its counters in the game.
    pub prism: PrismSurface,
    /// The summon commands the bridge hooks (`_hooksComment`).
    pub hooks: SummonHooks,
}

/// SSOT `summons.hooks`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SummonHooks {
    pub shard: SummonHook,
    pub prism: SummonHook,
    pub remnant: SummonHook,
    /// The command methods that apply a summon's answer, each hooked.
    pub methods: Vec<String>,
    /// One champion of a response's list.
    pub hero_id_field: String,
    pub hero_type_field: String,
}

/// One hooked summon command, and where its data sits.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SummonHook {
    pub command: String,
    #[serde(default)]
    pub request_arg: Option<u8>,
    #[serde(default)]
    pub kind_field: Option<String>,
    pub response_arg: u8,
    /// The response's champion list; none for a one-champion response.
    #[serde(default)]
    pub heroes_field: Option<String>,
    /// A one-champion response's own fields.
    #[serde(default)]
    pub hero_id_field: Option<String>,
    #[serde(default)]
    pub hero_type_field: Option<String>,
}

/// SSOT `summons.remnant` (`_remnantComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemnantSurface {
    /// The resource name — the card's kind and the raw resource key.
    pub kind: String,
    /// App-model static rules: chances by category, one Mercy, the price.
    pub rules_path: String,
    pub chances_field: String,
    pub step_field: String,
    pub from_field: String,
    pub price_field: String,
    pub mercy_rarity: String,
    /// A category that is not a champion rarity, onto the one it draws.
    pub rarity_of: std::collections::BTreeMap<String, String>,
    /// User-model object holding the summons since the last `mercy_rarity`.
    pub count_path: String,
    pub count_field: String,
    pub total_field: String,
}

/// SSOT `summons.prism` (`_prismComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrismSurface {
    /// The black-market item name — the card's kind and the held item.
    pub kind: String,
    /// The running limited summon's rules (null while none runs).
    pub info_path: String,
    pub price_field: String,
    pub chances_field: String,
    pub mercy_field: String,
    pub from_field: String,
    pub step_field: String,
    /// The step is a percent here: divide by this for a fraction.
    pub step_scale: f64,
    pub rarity_of: std::collections::BTreeMap<String, String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShardsSurface {
    /// The session's list of held shards, one `{typeField, countField}` each.
    pub list_path: String,
    pub type_field: String,
    pub count_field: String,
    /// The shard kind enum (`ShardTypeId`).
    pub enum_type: String,
    /// Summon currencies held as black-market ITEMS (Prism Crystals), by
    /// `BlackMarketItemId` name — each read at `items_path.<id>.<item_count_field>`.
    pub summon_items: Vec<String>,
    pub items_path: String,
    pub item_count_field: String,
    /// The black-market item id enum (`BlackMarketItemId`).
    pub item_enum_type: String,
    /// A shard kind's l10n name key, `{id}` its `ShardTypeId` number.
    pub name_key: String,
    /// A black-market item's l10n name key, `{id}` its item number.
    pub item_name_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceIds {
    /// The resource id enum (`ResourceTypeId`) — every id the game knows.
    pub enum_type: String,
    /// The static helper that answers a resource's icon and name.
    pub helper_type: String,
    pub icon_method: String,
    pub name_method: String,
    /// A crypt key's resource id is this prefix + the faction.
    pub faction_key_prefix: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Paths {
    pub quest_states: String,
    pub account_level: String,
    pub account_total_power: String,
    /// Display name + social id. The neighbouring model fields hold the email
    /// and a session token — never read those (see the SSOT comment).
    pub account_name: String,
    pub account_social_id: String,
    /// Clan tag — lazy-loaded by the game (null until the clan screen has
    /// been shown once this session), so reads are best-effort.
    pub alliance_tag: String,
    pub alliance_has_alliance: String,
    pub village_produced_gems: String,
    pub resources_root: String,
    /// Session hero records keyed by inventory hero id (`#<id>` indexes).
    pub hero_by_id: String,
    /// The hero record's in-game lock (a bool).
    pub hero_locked_field: String,
    /// The game's command that TOGGLES a hero's lock (SSOT `_heroLockCommandComment`).
    pub hero_lock_command: String,
    /// The hero's learned-masteries record field (null until learned).
    pub hero_mastery_field: String,
    /// List<int> member on that record: the learned mastery ids (500xxx).
    pub hero_masteries_list_field: String,
    /// THE change signal: the .NET modification counter on the pending-push
    /// artifact dictionary. Bumps on every write, replaces included — the one
    /// field verified to catch an in-place gear upgrade.
    pub artifact_updated_version: String,
    /// Entry count of that dictionary — moves only when a piece joins it, so
    /// it misses re-edits of an already-pending piece. Companion signal.
    pub artifact_updated_count: String,
    /// Server-acknowledged revision. Does NOT move on local edits; kept as a
    /// companion so a server push also reads as "changed".
    pub artifact_revision: String,
    /// Champions per location. A vault↔collection move shifts two of these by
    /// one — the champion signal that works, where every dictionary counter
    /// fails (a move mutates the Hero object in place).
    pub hero_inventory_count: String,
    pub hero_storage_count: String,
    pub hero_bathhouse_count: String,
    /// Nullable champion revision — companion, in case it also covers
    /// in-place edits (level, rank) that the location tallies cannot see.
    pub hero_global_revision: String,
    /// Highest hero id issued; moves when a NEW champion arrives.
    pub hero_last_id: String,
    /// The account's relic list and its scalar members — the champion
    /// reader's (C#) spelling, shared with the Relics page's reader.
    pub relics_list_path: String,
    pub relic_instance_id_field: String,
    pub relic_type_id_field: String,
    pub relic_level_field: String,
    pub relic_rank_field: String,
    pub relic_activated_field: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Commands {
    pub alliance_check_in: String,
    pub collect_gems_from_mine: String,
    pub claim_quest_reward: String,
    pub claim_periodic_quest_reward: String,
    pub collect_reward_item: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Quests {
    pub completed_state_name: String,
    pub completed_state_number: i64,
    pub periodic_proto_start: i64,
    pub periodic_proto_end: i64,
    /// A live quest state's fields (`paths.questStates`).
    pub state_field: String,
    pub prize_given_field: String,
    pub id_field: String,
    pub prototype_field: String,
    pub periodic_group_field: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Inbox {
    pub items_path: String,
    /// An item's id (what `commands.collectRewardItem` takes) and its kind.
    pub id_field: String,
    pub type_id_field: String,
    pub notice_types: Vec<String>,
    /// An item's prize, and the Resources it gives (`_resourceClaimComment`).
    pub prize_field: String,
    pub prize_resources_field: String,
    /// Account resource name -> the black-market item that refills it
    /// (`_refillItemsComment`).
    pub refill_items: HashMap<String, String>,
    /// When the item runs out: a DateTime, read as its ticks.
    pub valid_till_field: String,
    pub ticks_field: String,
}

/// Energy in the inbox and the window that sells it (SSOT `energy`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Energy {
    /// The black-market item that fills the energy to the account's cap.
    pub flask_item: String,
    /// A prize's black-market items, and that dictionary's first key, first
    /// value and number of entries, as a property chain.
    pub prize_items_field: String,
    pub first_key: String,
    pub first_value: String,
    pub entry_count: String,
    /// The energy cap per account level, level 1 first (app model).
    pub limits_path: String,
    /// Energy's resource type, on a screen's resource counters.
    pub resource_type_id: i64,
    /// A navigation target whose screen has the energy counter.
    pub counter_screen: String,
    pub overlay: String,
    /// Switches the window to what gems buy; `side` then reads `offer_side`.
    pub show_offer: String,
    pub side: String,
    pub offer_side: i64,
    /// The window's buttons: how many one press buys, whether it may, the
    /// price, its picture, and the press.
    pub buttons: String,
    pub buy_count: String,
    pub can_purchase: String,
    pub price: String,
    pub price_icon: String,
    pub gem_icon: String,
    pub purchase: String,
}

/// A game resource the autopilot gates on, verified by the game-truth check.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Resource {
    /// The property name — spelled, or resolved from `ref_path` at load.
    #[serde(default)]
    pub name: String,
    /// Where this name already stands in the SSOT; `None` once resolved.
    #[serde(default, rename = "ref")]
    pub ref_path: Option<String>,
    pub used_for: String,
    /// Which spend proxy of the change probe this resource is, if any
    /// (SSOT `_spendSignalComment`).
    #[serde(default)]
    pub spend_signal: Option<SpendSignal>,
}

/// The change probe's spend proxies: levelling/ranking costs silver, battles
/// cost energy — the only signal that catches an IN-PLACE champion edit,
/// which moves no counter at all. A proxy, not a detector: it also fires on
/// sells and campaign runs, which is the correct trade (a false positive
/// costs one read; a false negative leaves the screen stale).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SpendSignal {
    Silver,
    Energy,
}

impl SpendSignal {
    /// Every spend proxy, so a check over them names the list once.
    pub const ALL: [SpendSignal; 2] = [SpendSignal::Silver, SpendSignal::Energy];
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Arena {
    pub dialogs: ArenaDialogs,
    pub contexts: ArenaContexts,
    pub paths: ArenaPaths,
    /// The two enemy lists the arena steps play from, one recipe per kind.
    pub boards: ArenaBoards,
    /// Field names both lists share.
    pub board: ArenaBoardFields,
    /// An enemy's clan off the game's notes (SSOT `arena._clansComment`).
    pub clans: ArenaClans,
    pub saved_teams: ArenaSavedTeams,
    pub result: ArenaResultFields,
    pub refill: ArenaRefill,
    pub tag_team_result: TagTeamResultFields,
    /// The game's own log of recent battles, both sides (SSOT
    /// `arena._defenceLogComment`).
    pub defence_log: DefenceLogFields,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaClans {
    /// Dictionary<user id, UserNote>, read by key.
    pub user_notes: String,
    /// The UserNote's Nullable clan id; null = no clan.
    pub user_alliance_id: String,
    /// Dictionary<clan id, AllianceNote>, read by key.
    pub alliance_notes: String,
    pub alliance_tag: String,
    pub alliance_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DefenceLogFields {
    pub classic: DefenceLogPaths,
    pub tag_team: DefenceLogPaths,
    pub time: String,
    /// .NET ticks; `arena::ticks_to_unix_ms` reads them.
    pub ticks: String,
    pub user_id: String,
    pub name: String,
    pub won: String,
    pub points: String,
    pub initiated: String,
    pub rounds: String,
    pub round_won: String,
    pub round_lost: String,
    pub slots: String,
    pub hero_type: String,
    /// A setup's exact power (`TeamSetup.CombatPower`).
    pub power: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DefenceLogPaths {
    pub logs: String,
    pub attackers: String,
    pub attackers_is_list: bool,
    pub defence: String,
    pub defence_is_list: bool,
}

/// Tag Team's two result dialogs (SSOT `arena._tagTeamResultComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagTeamResultFields {
    pub reward_dialog: String,
    pub summary_dialog: String,
    pub quick_overlay: String,
    /// The overlay between two battles of one series (the HUD stays open).
    pub between_rounds: String,
    pub series_won: String,
    pub is_quick: String,
    pub net_points: String,
    pub enemy_name: String,
    pub rounds: String,
    pub round_result: String,
    pub round_points: String,
    pub round_player_power: String,
    pub round_enemy_power: String,
    pub round_player_hero_stats: String,
    pub round_enemy_hero_stats: String,
    pub close: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaBoards {
    pub classic: ArenaBoardPaths,
    pub tag_team: ArenaBoardPaths,
}

/// One enemy list, Classic or Tag Team (SSOT `arena._boardsComment`). An
/// empty string means "this kind has no such step" (Classic has no `teams`
/// level, Tag Team no `rowPlayable`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaBoardPaths {
    /// Our navigation key for the screen (`navigation.targets`).
    pub screen: String,
    pub list: String,
    pub picker: String,
    pub tab: String,
    pub rows: String,
    pub row_name: String,
    pub row_power: String,
    pub row_playable: String,
    pub row_model: String,
    pub setups: String,
    pub setups_is_list: bool,
    pub teams: String,
    pub heroes: String,
    pub hero_avatar: String,
    pub refresh: String,
    pub open_picker: String,
    pub open_picker_takes_model: bool,
    /// Per defence team, how our battle against it went (Tag Team; empty
    /// for Classic, whose enemy record carries it).
    pub team_status: String,
    /// The account resource key the battles spend.
    pub tokens: String,
    /// The same token as a ResourceTypeId value — how the screen's counter
    /// for it is found (`arena.refill`).
    pub token_resource: i64,
    pub teams_per_battle: usize,
    /// The user-model DateTime of the last new list (`board._freeEveryComment`).
    pub last_refresh: String,
    /// The static seconds between free lists: `<path>.<field>`.
    pub free_every: String,
    /// The picker's empty-every-team call (Tag Team's bin); "" where the
    /// picker has none (Classic), and the squad is emptied row by row.
    #[serde(default)]
    pub clear_teams: String,
}

/// The token refill window (SSOT `arena._refillComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaRefill {
    /// False while the game sells no refill (a daily limit used up).
    pub can_purchase: String,
    pub counters: String,
    pub resource_type: String,
    pub open_refill: String,
    pub overlay: String,
    pub owned: String,
    pub held_count: String,
    /// The held refill `apply_item` uses (an InboxItem), and its expiry.
    pub owned_item: String,
    pub valid_till: String,
    pub price: String,
    pub apply_item: String,
    pub purchase: String,
    pub close: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaBoardFields {
    pub free_refresh_available: String,
    pub free_refresh_time_left: String,
    /// A DateTime's ticks field (`_freeEveryComment`).
    pub ticks: String,
    /// The countdown text's unit letters → seconds (`_countdownUnitsComment`).
    pub countdown_units: std::collections::HashMap<String, i64>,
    pub refresh_price_count: String,
    pub getter: String,
    pub user_id: String,
    pub name: String,
    pub status: String,
    pub account_power: String,
    pub combat_power: String,
    pub hero_base_type: String,
    pub status_we_lost: i64,
    pub status_we_won: i64,
}

/// The game's saved teams (SSOT `arena._savedTeamsComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaSavedTeams {
    pub path: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub heroes: String,
    pub hero_id: String,
    pub select: String,
    /// On the picker: the Saved Team ids `select` last chose (`Int32[]`).
    pub selected: String,
    pub required: String,
    /// The preset item's own fields.
    pub type_field: String,
    pub empty_field: String,
    pub id_field: String,
    pub name_field: String,
    pub position_field: String,
}

/// The arena result screen's own fields (SSOT `arena._resultComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaResultFields {
    pub player_hero_stats: String,
    pub enemy_hero_stats: String,
    pub points: String,
    pub enemy_name: String,
    pub enemy_power: String,
    pub player_power: String,
    pub close: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaDialogs {
    pub list: String,
    pub heroes_selection: String,
    pub battle_finish: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaContexts {
    pub opponent_row: String,
    pub heroes_selection: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaPaths {
    pub opponent_list: String,
    pub opponent_user_id_field: String,
    pub opponent_team_power_value: String,
}

/// The gear upgrade commands. `instant_command` is the one to drive: its
/// `UpgradeLevelLimit` IS honoured, so one dispatch walks a piece to a target
/// with no UI open. The manifest also records the single-attempt, local and
/// bulk variants and the upgrade OVERLAY's walk for the next maintainer —
/// nothing here reads them, so nothing here names them (a field is added the
/// day a Rust caller reads it).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Upgrade {
    /// Walks to `UpgradeLevelLimit` in one call — what the app uses.
    pub instant_command: String,
    pub dto: String,
    pub dto_artifact_field: String,
    pub dto_location_field: String,
    pub dto_level_limit_field: String,
    /// The DTO's `ArtifactLocation` for a vault piece, and for one still in
    /// the inbox — unclaimed gear can be levelled where it lies.
    pub location_inventory: i64,
    pub location_inbox: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sell {
    pub command: String,
    pub dto: String,
    pub dto_storage_field: String,
    pub dto_heroes_field: String,
}

/// The gear panel's SELL MODE — the staging route where the app ticks pieces
/// and the player presses the game's own Sell button. Probed live;
/// the SSOT's `_sellScreenComment` lists the seven facts that shape a driver
/// (per-tab mode, stub cells, toggle clicks, the Equipped filter, …). Paths
/// are relative to `Checkroom::dialog`, and the champion/gear-panel
/// preconditions are the checkroom's own keys.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SellScreen {
    pub tabs: SellTabs,
    pub button: SellButton,
    pub panel: SellPanel,
    pub equipped_filter: SellEquippedFilter,
    /// Turning the Equipped filter on switches Storage OFF; this turns it
    /// back on so both families of piece stay listed.
    pub storage_filter: SellStorageFilter,
    pub items: SellItems,
    /// The piece the player tapped outside sell mode — what Mirror follows
    /// game→app. See the SSOT's `_selectedPieceComment`.
    pub selected_piece: SellSelectedPiece,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelicsSurface {
    pub stones_list_path: String,
    pub stone_id_field: String,
    pub stone_type_id_field: String,
    pub sockets_field: String,
    pub socket_shape_field: String,
    pub socket_stone_id_field: String,
    /// The Live Arena gemstones' superGroup (`_liveArenaStoneGroupComment`).
    pub live_arena_stone_group: String,
    pub level_up_command: String,
    pub level_up_dto: String,
    pub level_up_relic_field: String,
    pub level_up_count_field: String,
    pub rank_up_command: String,
    pub rank_up_dto: String,
    pub rank_up_relic_field: String,
    pub rank_up_materials_field: String,
    pub rank_up_basalt_field: String,
    /// Assembly-qualified `List<Int32>` for the bridge's `new:` spec.
    pub int_list_type: String,
    pub storage_path: String,
    pub open_storage_method: String,
    pub storage_tabs: RelicStorageTabs,
    pub storage_context_path: String,
    pub tabs_context_path: String,
    pub switch_tab_method: String,
    pub display_mode_path: String,
    pub enter_sell_mode_method: String,
    pub apply_sell_mode_method: String,
    pub tab_paths: RelicTabPaths,
    pub selection_holder_field: String,
    pub try_select_method: String,
    /// The tab's own tile click: out of sell mode it shows the item.
    pub item_clicked_method: String,
    /// The storage's Equipped / Socketed filter per tab, under the storage context.
    pub equipped_filter_paths: RelicTabPaths,
    pub filter_active_method: String,
    pub filter_switch_method: String,
    /// The tab's call that repaints one tile after the holder changed.
    pub item_selection_changed_method: String,
    pub for_sell_state: i64,
    pub not_selected_state: i64,
    pub notify_sell_method: String,
    pub sell_panel_path: String,
    pub selected_items_field: String,
    /// The sell panel's field naming the tab on screen (a `storage_tabs` value).
    pub sell_tab_field: String,
    /// The `List<Int32>`'s live count — the array beyond it holds stale ids.
    pub selected_items_size_field: String,
    /// The `List<Int32>`'s backing `Int32[]`.
    pub selected_items_array_field: String,
    pub cancel_method: String,
}

/// The relic storage's two tabs, by the game's `RelicsStorageTab` value.
#[derive(Debug, Deserialize, Clone, Copy)]
pub struct RelicStorageTabs {
    pub relics: i64,
    pub stones: i64,
}

#[derive(Debug, Deserialize)]
pub struct RelicTabPaths {
    pub relics: String,
    pub stones: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SellSelectedPiece {
    pub storage_panel_visible_path: String,
    /// The storage panel shows glyphs and stones too; only an artifact is a
    /// piece to follow.
    pub storage_panel_is_artifact_path: String,
    pub storage_panel_artifact_path: String,
    pub equipped_panel_visible_path: String,
    pub equipped_panel_artifact_path: String,
    pub id_field: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SellTabs {
    pub context_path: String,
    pub switch_method: String,
    pub index_path: String,
    pub items_field: String,
    pub artifacts: i64,
    pub accessories: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SellButton {
    pub path: String,
    pub activate_method: String,
    pub active_path: String,
    pub enabled_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SellPanel {
    pub path: String,
    pub visible_path: String,
    pub count_path: String,
    pub price_silver_path: String,
    pub equipped_count_field: String,
    pub is_accessory_field: String,
    pub storage_list_path: String,
    /// The panel's Cancel: clears every tick, sells nothing.
    pub cancel_command: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SellEquippedFilter {
    pub path: String,
    pub activate_method: String,
    pub active_path: String,
    pub by_equipped_getter: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SellStorageFilter {
    pub path: String,
    pub activate_method: String,
    pub active_path: String,
    pub by_storage_getter: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SellItems {
    pub click_context_path: String,
    pub click_method: String,
    pub artifact_groups_path: String,
    pub accessory_main_group_path: String,
    pub accessory_other_groups_path: String,
    pub group_items_path: String,
    /// Under an ACCESSORY faction group: the per-set sub-groups, each with
    /// its own `group_items_path` — where the set pieces are listed.
    pub accessory_sub_groups_path: String,
    /// On an accessory faction group and on each of its set sub-groups: a
    /// value-type key whose i64 packs the faction id (low 32 bits) and the
    /// set kind id (high 32) — see the SSOT's `_groupKeyComment`.
    pub accessory_group_key_field: String,
    /// On an artifact set group: the set kind id, an `IntProperty`.
    pub artifact_group_set_path: String,
    pub id_path: String,
    pub id_field: String,
    pub stub_field: String,
    pub sell_mark_field: String,
    pub has_owner_field: String,
    pub sell_price_field: String,
}

/// The artifact-equip verbs. `activate`/`deactivate` take plain int
/// constructor arguments `(heroId, artifactId)` and `swap`
/// `(heroId, ownerId, fromId, toId)` — verified live, see the SSOT's
/// `_argsComment`. The slot-by-slot walk uses only activate/deactivate
/// (uniform clear→free→activate sequence); swap stays
/// documented here because its ctor shape was verified and may return.
///
/// The `bulk_*`/`move_*` names are the FAST route the walk is now a fallback
/// to: `DeactivateArtifactsCmd` takes everything off one champion in a single
/// call, then `BulkActivateArtifactCmd(dto)` fills every slot in another —
/// the same machinery the game's own gear presets use.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Equip {
    pub activate_command: String,
    pub swap_command: String,
    pub deactivate_command: String,
    /// Vault ceilings (gear / accessories are separate pools) — the equipper
    /// refuses a plan whose transient peak would not fit.
    pub capacity: u32,
    pub accessory_capacity: u32,
    /// The whole build in two calls: one bulk deactivate per champion
    /// involved, then one bulk activate — plus that activate's request DTO
    /// and its four members.
    pub bulk_command: String,
    pub bulk_request_dto: String,
    pub deactivate_many_command: String,
    pub bulk_hero_field: String,
    pub bulk_moves_field: String,
    pub bulk_preset_ids_field: String,
    pub bulk_auto_equip_field: String,
    /// The ONLY member of a per-slot move dto that is ever set. Its two
    /// siblings (the swap form) are deliberately unnamed — see the SSOT's
    /// `_moveSwapFieldsComment`.
    pub move_to_field: String,
}

/// Which scene a champion stands in (`_showcaseComment`). How a model and a
/// scene are read and drawn is plaCast's (`plaCast/crates/gameart/showcase.json`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Showcase {
    pub scene_by_faction: HashMap<String, String>,
}

/// The fitting room — the game's own "checkroom".
///
/// Two plain game commands drive it (a bool toggle and an add/remove by
/// artifact id), so nothing here walks the view layer; the paths are only for
/// READING state back, which is what makes each step idempotent.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkroom {
    /// The champion overlay that hosts the whole screen.
    pub dialog: String,
    /// Scene-name PREFIX — the champion screens are per-faction scenes
    /// (`HeroShowcaseElves`, `HeroShowcaseDesert`, …).
    pub scene: String,
    /// Navigation key that opens the champion screen.
    pub navigation_target: String,
    /// The champion list, and how a row is found and pressed.
    pub heroes_list_path: String,
    pub hero_slots_path: String,
    pub hero_slot_id_path: String,
    pub hero_press_method: String,
    pub scroll_focus_method: String,
    /// Field on the overlay context holding the selected champion's id.
    pub selected_hero_id_field: String,
    pub active_path: String,
    pub button_active_path: String,
    pub button_enabled_path: String,
    pub preset_manager_active_path: String,
    pub presets_enabled_path: String,
    /// `_value` — a BoolProperty's payload; C# bools are one byte, so mask
    /// the walker's wider hint with 0xFF.
    pub property_value_field: String,
    /// `CheckroomActiveCmd(bool)`.
    pub active_command: String,
    /// `CheckroomArtifactCmd(int? add, int? remove)`.
    pub artifact_command: String,
    pub context_path: String,
    pub staged_list_path: String,
    /// A rack cell holds an avatar context, not an id; the real model object
    /// hangs off that and carries the id.
    pub staged_item_artifact_path: String,
    pub artifact_id_field_parent: String,
    pub artifact_id_field: String,
    pub staged_item_has_artifact_field: String,
    /// True when the staged piece belongs to a champion — the portrait badge.
    pub staged_item_has_owner_field: String,
    pub empty_path: String,
    pub hero_stats_path: String,
    /// The nine named slot fields live under this context; clicking one opens
    /// the gear panel the checkroom button belongs to.
    pub equipment_slots_path: String,
    pub equipment_slot_click: String,
    pub equipment_slot_field: String,
    pub inventory_visible_path: String,
    pub item_card_path: String,
    pub item_card_hide_command: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ssot_deserializes() {
        let s = surface();
        assert!(!s.arena.dialogs.battle_finish.is_empty());
        assert_eq!(s.arena.boards.tag_team.teams_per_battle, 3);
        assert!(!s.arena.saved_teams.select.is_empty());
        assert!(!s.arena.tag_team_result.reward_dialog.is_empty());
        assert!(s.sell.command.contains("SellArtifactsWithEquipped"));
        assert!(s.equip.swap_command.contains("SwapArtifactCmd"));
        assert!(s.equip.bulk_command.contains("BulkActivateArtifactCmd"));
        assert!(s.equip.deactivate_many_command.contains("DeactivateArtifactsCmd"));
        assert!(!s.equip.move_to_field.is_empty());
        assert!(s.equip.capacity > 0 && s.equip.accessory_capacity > 0);
        // The Ring's rank gate — the axis the ascension table does not cover.
        assert_eq!(s.artifacts.slot_unlock_rank.get("7"), Some(&4));
        assert!(!s.battle.dialog.is_empty());
        assert!(s.battle.combat.ehp_max_mitigation > 0.0);
        assert!(!s.battle.stat_effect_kinds.is_empty());
        assert!(!s.battle.bonus_suffixes.flat.is_empty());
        // The upgrade overlay. Named here because `Surface` has no
        // `rename_all`, so a multi-word field that forgets its
        // `#[serde(rename)]` deserializes against a key the manifest does not
        // have — and the failure is a PANIC AT BOOT on a manifest that is
        // perfectly correct (which is exactly how `upgradeScreen` shipped
        // broken).
    }

    /// A soul id names its record by its digits: a leading 1, the grade, the
    /// rarity, then the hero's base type id in `heroIdDigits` digits.
    #[test]
    fn soul_ids_decode_by_the_layout() {
        let souls = &surface().altar_of_souls.souls;
        // Made-up ids: grade 5, rarity 4, hero 12340 — and grade 1, rarity 6.
        assert_eq!(
            souls.decode(15412340),
            Some(SoulId { grade: 5, rarity: 4, base_type_id: 12340 })
        );
        assert_eq!(souls.decode(11600010), Some(SoulId { grade: 1, rarity: 6, base_type_id: 10 }));
        // Too short to hold every field, and a hero id of zero.
        assert_eq!(souls.decode(5412340), None);
        assert_eq!(souls.decode(15400000), None);
        // Too long: a digit left over past the layout.
        assert_eq!(souls.decode(215412340), None);
        // A soul has 1 to 6 stars: grade 0 and grade 7 are no soul.
        assert_eq!(souls.decode(10412340), None);
        assert_eq!(souls.decode(17412340), None);
        assert_eq!(souls.decode(16412340).map(|s| s.grade), Some(6));
    }

    /// A `resources` entry that refs another path reads that path's name,
    /// so the Demon Lord's key property is spelled once (keyLegs).
    #[test]
    fn resource_refs_resolve_to_the_name_they_point_at() {
        let s = surface();
        assert!(s.resources.iter().all(|r| !r.name.is_empty() && r.ref_path.is_none()));
        assert!(s.resources.iter().any(|r| r.name == s.key_legs.clan_boss.keys));
        assert!(s.resources.iter().any(|r| r.name == s.arena.boards.classic.tokens));
    }

    /// Each spend proxy names exactly one resource, and its chain hangs off
    /// the resources root; the raw dictionary does too.
    #[test]
    fn spend_signals_and_raw_values_join_the_resources_root() {
        let s = surface();
        let root = format!("{}.", s.paths.resources_root);
        for signal in SpendSignal::ALL {
            let n = s.resources.iter().filter(|r| r.spend_signal == Some(signal)).count();
            assert_eq!(n, 1, "{signal:?} is flagged on exactly one resource");
            let path = s.spend_path(signal);
            assert!(path.starts_with(&root) && path.len() > root.len(), "{path}");
        }
        assert_ne!(s.spend_path(SpendSignal::Silver), s.spend_path(SpendSignal::Energy));
        assert_eq!(s.raw_values_path(), format!("{root}{}", s.price.raw_values));
    }

    /// The embedded manifest parses into the root surface, and carries no
    /// annotation.
    ///
    /// Every struct here is `rename_all = "camelCase"` (the root included —
    /// it once was not, and a field without its own rename made the app die
    /// at boot on a correct manifest), so a field's name IS its manifest key.
    /// A parse failure here is the same failure the app would boot into.
    #[test]
    fn the_manifest_parses_and_carries_no_annotation() {
        let raw: serde_json::Value =
            serde_json::from_str(raw_json()).expect("the embedded manifest is JSON");
        let obj = raw.as_object().expect("the manifest is an object");
        // A key the parse ignores is either an annotation (stripped before
        // embedding, so it cannot appear here) or a field nobody reads yet.
        // Either way it must not be a field the struct MEANT to read under a
        // different spelling.
        for key in obj.keys() {
            assert!(
                !key.starts_with('_'),
                "annotation {key} survived the strip — build.rs did not run"
            );
        }
        // The parse itself is the assertion: a renamed-wrong field panics.
        let _ = surface();
    }
}

/// What a routine's key legs read (SSOT `keyLegs`, `_keyLegsComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsSurface {
    pub clan_boss: KeyLegsClanBoss,
    pub faction_wars: KeyLegsFactionWars,
    pub doom_tower: KeyLegsDoomTower,
    pub cursed_city: KeyLegsCursedCity,
    pub grim_forest: KeyLegsGrimForest,
    pub iron_twins: KeyLegsIronTwins,
    pub background: KeyLegsBackground,
    pub tag_team_key: KeyLegsTagTeamKey,
    /// Each key leg's group of the game's saved teams (`_presetTypesComment`).
    pub preset_types: std::collections::HashMap<String, String>,
}

/// The Iron Twins Fortress leg (`keyLegs._ironTwinsComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsIronTwins {
    /// The account's keys, by their `/resources` name.
    pub keys: String,
    /// The key counter's ResourceTypeId on the dungeon screen.
    pub key_resource: i64,
    pub settings: String,
    pub max_keys: String,
    /// Under a static stage: its region's open days (a List<DayOfWeek>).
    pub open_days: String,
    /// The DayOfWeek enum: its names to numbers (Sunday 0).
    pub day_of_week_enum: String,
    /// The resource counters on the dungeon screen (`dungeon.dialogs.list`).
    pub counters: String,
    /// Corpus region key -> its `navigation.dungeonRegions` door.
    pub doors: std::collections::BTreeMap<String, String>,
}

/// The Cursed City leg (`keyLegs._cursedCityComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsCursedCity {
    pub area: String,
    pub main_boss_region: String,
    pub keys: String,
    pub stages: String,
    pub is_passed: String,
    pub keys_required: String,
    pub rotation: KeyLegsCityRotation,
    pub map: KeyLegsCityMap,
}

/// The rotation's record, a static getter (`keyLegs.cursedCity._rotationComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsCityRotation {
    #[serde(rename = "type")]
    pub type_name: String,
    pub get: String,
    pub key_stages: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsCityMap {
    pub screen: String,
    pub hud: String,
    pub selected: String,
    pub set: String,
    pub read: String,
    pub changed: String,
    pub difficulty_of: std::collections::HashMap<String, i64>,
    pub tiles: String,
    pub tile_prefix: std::collections::HashMap<String, String>,
    pub tile_stage: String,
    pub stage_id: String,
    pub tile_open: String,
    pub root: String,
    pub main_boss: String,
}

/// The Grim Forest leg (`keyLegs._grimForestComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsGrimForest {
    pub area: String,
    pub energy: String,
    pub account: ForestAccount,
    pub goblins: ForestGoblins,
    pub goals: ForestGoals,
    pub map: KeyLegsForestMap,
    pub popup_container: String,
    pub popups: Vec<ForestPopup>,
    pub picker: ForestPicker,
    pub decks: ForestDecks,
    pub cards: ForestCards,
}

/// A squad level-up's trait card offer (`keyLegs.grimForest._cardsComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestCards {
    pub context: String,
    pub items: String,
    pub card: String,
    pub id: String,
    pub pick: String,
    pub selected: String,
    pub collect: String,
    /// The offer's card ids, under a difficulty's `account.data` entry:
    /// not empty while an offer waits, shown or not.
    pub waiting: String,
    /// The map HUD's own close: it leaves the map.
    pub leave: String,
}

/// A difficulty's deck setup before its first tap (`keyLegs.grimForest._decksComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestDecks {
    pub intro_context: String,
    pub open_setup: String,
    pub setup_context: String,
    pub deck1: String,
    pub deck2: String,
    pub deck_size: String,
    pub confirm: String,
}

/// What each Grim Forest difficulty holds (`keyLegs.grimForest._accountComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestAccount {
    pub data: String,
    pub difficulty: String,
    pub decks: String,
    pub cards: String,
    pub redraws: std::collections::HashMap<String, String>,
    pub charms: std::collections::HashMap<String, String>,
    /// The Grim Crowns held, a resource per difficulty
    /// (`keyLegs.grimForest.account._crownsComment`).
    pub crowns: std::collections::HashMap<String, String>,
    /// Per (zone, sub-zone), the random-spawn counters
    /// (`keyLegs.grimForest.account._spawnsComment`).
    pub spawns: String,
    pub spawn_zone: String,
    pub spawn_sub_zone: String,
    pub since: String,
    pub cooldown: String,
}

/// The Golden Goblin's damage tiers: the thresholds per zone and the ones
/// each goblin slot reached (`keyLegs.grimForest._goblinsComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestGoblins {
    pub slots: String,
    pub entries: String,
    pub value: String,
    pub reached: String,
    pub count: String,
    pub tiers: String,
    pub tier_difficulty: String,
    pub rewards: String,
    pub zone: String,
    pub prizes: String,
}

/// What a walk of empty steps is for: the chest quest and the charm goal
/// (`keyLegs.grimForest._goalsComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestGoals {
    pub states: String,
    pub state_id: String,
    pub in_progress: String,
    pub by_forest: String,
    pub required: String,
    pub collected: String,
    pub difficulty: String,
    pub slot_types: String,
    pub chest_kinds: Vec<String>,
    pub charm_goal: String,
    pub want: std::collections::HashMap<String, String>,
}

/// A Grim Forest fight's picker: its draw (`keyLegs.grimForest._pickerComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestPicker {
    pub had_drawn: String,
    pub draw: String,
    pub drawn: String,
    pub open_redraw: String,
    pub draw_popup: String,
    pub redraw: String,
}

/// A pop-up a Grim Forest slot leaves up, and the button that closes it.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestPopup {
    pub view: String,
    pub press: String,
    /// Set on the crowns pop-up, which also answers a tap on a locked
    /// final boss (`keyLegs.grimForest._crownsComment`).
    #[serde(default)]
    pub locks: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsForestMap {
    pub screen: String,
    pub hud: String,
    pub dropdown: String,
    pub selected: String,
    pub set: String,
    pub read: String,
    pub changed: String,
    pub difficulty_of: std::collections::HashMap<String, i64>,
    pub root: String,
    pub items: String,
    pub count: String,
    pub value: String,
    pub slot: String,
    pub kind: String,
    pub stage: String,
    pub stage_id: String,
    pub state: String,
    pub dynamic: String,
    pub connections: String,
    pub open: String,
}

/// Background battles (`keyLegs._backgroundComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsBackground {
    /// One opener per picker kind; the picker declares exactly one of them.
    pub open_overlay: Vec<String>,
    pub overlay_context: String,
    pub max_tickets: String,
    /// The settings' gem key box (Iron Twins): unticked before a run.
    pub auto_buy_keys: String,
    /// The settings' "continue on defeat" box: ticked for a leg with retries.
    pub continue_on_defeat: String,
    pub bool_set: String,
    pub bool_set_on: String,
    pub bool_set_off: String,
    pub start_repeat: String,
    pub state: String,
    pub active: String,
    pub battles: String,
    pub victories: String,
    pub stage_id: String,
    pub run_state: String,
    pub idle_state: String,
    pub show_type: String,
    pub show: String,
    pub show_arg: String,
    /// The Multi-Battle settings' own Super Raids box (`_overlaySuperRaidComment`).
    pub overlay_super_raid: SuperRaidToggle,
    /// Stops a run that is going (`_stopRunsComment`).
    pub stop_runs: String,
    /// The areas a run leaves playable (`_freeAreasComment`).
    pub free_areas: Vec<String>,
    pub status_overlay: String,
    pub results_available: String,
    pub read_bool: String,
    pub result_click: String,
    pub rewards_overlay: String,
    pub close: String,
    pub clear_stats: String,
    pub clear_cache: String,
    /// The champions a run holds — on the wrapper while one is going, on
    /// `report` while an ended run is unseen (`_heldComment`).
    pub heroes_in_run: String,
    pub report: String,
    pub result_seen: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsClanBoss {
    pub keys: String,
    pub settings: String,
    pub max_keys: String,
    pub free_key_hours: String,
    pub refresh_hour_utc: String,
    pub start_time: String,
    pub ticks: String,
    pub bosses: String,
    pub id: String,
    pub attacks: String,
    pub damage: String,
    pub spent_keys: String,
    pub user_id: String,
    pub quick_max: String,
    pub quick_max_field: String,
    pub reward_ranges: String,
    pub low_percent: String,
    /// Chests still waiting (`_pendingRewardsComment`): difficulty -> list.
    pub pending: String,
    /// One page per chest; `reward_close` shows the next, until it is gone.
    pub reward_overlay: String,
    pub reward_close: String,
    /// On `clanBoss.enemiesDialog`: the difficulty list and its claim.
    pub battle_context: String,
    pub enemies: String,
    pub has_prizes: String,
    pub claim: String,
    pub select: String,
    pub claim_enabled: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsFactionWars {
    pub stage_results: String,
    pub passed: String,
    pub open: KeyLegsFactionOpen,
    pub map: KeyLegsFactionMap,
    pub wrapper: String,
    pub max_seen: String,
    pub hard: String,
}

/// Which crypts are open, off the rotation record (`keyLegs.factionWars._openComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsFactionOpen {
    pub holder: String,
    pub get: String,
    pub days: String,
}

/// The Faction Wars map (`keyLegs.factionWars._mapComment`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsFactionMap {
    /// The navigation target that brings the map up.
    pub screen: String,
    pub hud: String,
    pub fraction_enum: String,
    /// The AreaTypeId whose regions are the crypts.
    pub area: String,
    /// The map's difficulty dropdown (`_difficultyComment`).
    pub selected: String,
    pub set: String,
    pub read: String,
    pub difficulty_of: std::collections::HashMap<String, i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsDoomTower {
    /// A secret room's opening floor (`_secretChamberComment`).
    pub secret_chamber: String,
    pub open_stage_id: String,
    pub gold_keys: String,
    pub silver_keys: String,
    pub wrapper: String,
    pub region: String,
    pub left: String,
    pub left_seconds: String,
    pub difficulties: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyLegsTagTeamKey {
    pub advanced_field: String,
    pub definitions: String,
    pub prize_items: String,
    pub item: String,
}

/// The Doom Tower map (SSOT `doomTower`, `_doomTowerComment`): its HUD, the
/// difficulty it shows, and the three slot lists a floor is clicked in.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DoomTowerSurface {
    /// The navigation target that brings the map up.
    pub screen: String,
    pub hud: String,
    pub selected_difficulty: String,
    /// Sets the map's difficulty, then the dropdown's own change handler.
    pub set_difficulty: String,
    pub difficulty_changed: String,
    pub difficulty_enum: String,
    pub map_slots: String,
    pub boss_slots: String,
    pub secret_slots: String,
    pub map_slot_count: u32,
    pub floors_per_boss: u32,
    pub slot_stage: String,
    pub slot_level: String,
    pub stage_id: String,
    pub slot_click: String,
    pub property_read: String,
}
