//! User-editable configuration for machine- and account-specific data.
//!
//! Everything that varies per install — game path, runtime-bundle path, how the
//! bridge is loaded, account defaults — lives in one TOML file, so nothing is
//! hardcoded in the binaries. The file is installed with commented defaults on
//! first run and never overwritten afterwards ([`ensure`]); empty values fall
//! back to sensible auto-located defaults ([`Config::effective_game_dir`],
//! [`Config::effective_bundle_dir`]).

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub use gamelink::place::FightPlace;

mod migrate;
pub use migrate::{capitalized, respelled};

/// The commented default file written on first run.
pub const DEFAULT_TOML: &str = include_str!("../default-config.toml");

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub paths: Paths,
    pub launch: Launch,
    pub ports: Ports,
    pub recorder: Recorder,
    pub optimizer: Optimizer,
    pub stats: StatsDisplay,
    pub arena: ArenaLearning,
    pub battle_model: BattleModel,
    pub enemy: EnemyDefaults,
    /// The NAMED enemies the optimizer offers — numbers enemies ("Squishy")
    /// and starred fights alike, ONE list. A LIST
    /// rather than a map: the order is the user's, and the UI shows it as
    /// given.
    ///
    /// STORED AS WRITTEN, and only what the user has actually touched: the
    /// three BUILT-IN ones are merged back in on read by the UI
    /// (`namedEnemies` in `src/optimizer/model.ts`), which is the one place
    /// that knows their numbers. So an empty list here means "the shipped
    /// three, untouched" rather than "none". Rust does not resolve them
    /// itself on purpose — nothing on this side reads them.
    pub enemies: Vec<NamedEnemy>,
    pub roster: Roster,
    pub gear: Gear,
    pub nav: Nav,
    pub appearance: Appearance,
    pub selection: Selection,
    pub battles: BattleSettings,
    pub sfc: Sfc,
    pub profile: Profile,
    pub agent: Agent,
    pub about: About,
    pub updates: Updates,
    /// The add-ons' settings (`docs/modules.md`): kept as they are, read by
    /// the one that wrote them.
    pub ext: std::collections::BTreeMap<String, toml::Value>,
}

/// Carrying the user's own work between two machines (the same player
/// on two PCs, one after the other, sharing a directory in
/// OneDrive).
///
/// The split this section rests on: everything the app READS FROM THE GAME
/// (the vault, the roster, stat bonuses, icons) is re-read by one
/// `store_sync` on the other machine and never travels. What the user
/// AUTHORED — presets, builds, per-champion settings, optimizer history and
/// UI, tasks/plans, the app's own champion and gear tags, and this config —
/// exists nowhere but here, so it is what a profile bundle carries.
///
/// Machine-specific paths are deliberately NOT in the bundle (see
/// `profile::bundle`): `game_dir`, `launcher_exe`, `bundle_dir` and the ports
/// describe THIS install, and restoring one PC's game path onto another
/// breaks the bridge on arrival.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Profile {
    /// The shared directory — a folder in OneDrive/Dropbox/a network share,
    /// set to the SAME place on both machines. Empty = the whole feature is
    /// off, which is the shipped state: nothing is written anywhere until the
    /// user names a directory.
    pub dir: String,
    /// Write the profile bundle as the user works.
    ///
    /// Two files with different jobs, which is what keeps this from churning:
    /// `profile.json.zst` is the SYNC COPY, overwritten in place (no history,
    /// so fifty writes an evening cost one file), while `backups/` keeps
    /// the HISTORY under [`Self::backup_cooldown_minutes`] and generational
    /// thinning.
    pub auto_backup: bool,
    /// What happens when the shared directory holds a bundle newer than this
    /// machine's own last write:
    ///
    /// - `"prompt"` — ask, naming both timestamps (the default: it cannot
    ///   lose work, and costs one click per handoff).
    /// - `"silent"` — load it without asking.
    /// - `"never"` — ignore it. Backups are still WRITTEN; only the reading
    ///   side is off.
    ///
    /// A string rather than a bool because there are three answers and the
    /// user picks per machine.
    pub auto_restore: String,
    /// Minimum gap between KEPT backups, in minutes. The app autosaves
    /// constantly — settings per keystroke (debounced), presets on every
    /// edit, a history row per finished run — so an event-driven backup would
    /// leave dozens of files in an evening. A new backup is kept only when
    /// the content actually changed AND the newest one is older than this.
    ///
    /// The sync copy ignores this entirely; it is always current.
    pub backup_cooldown_minutes: u32,
    /// Keep recorded fights at all. ON by default — an app that records
    /// fights and then discards them is not a replay archive.
    ///
    /// There is no "carry them too" any more: the
    /// archive lives INSIDE [`Self::dir`] with everything else, so it travels
    /// with the rest rather than on a channel of its own. What is left to
    /// decide is whether it is kept, because it is the one piece whose cost is
    /// real: 102 MB for 201 fights on the author's machine, against kilobytes
    /// for the whole authored tier.
    ///
    /// Off does NOT stop recording — the Battle page still replays the
    /// session's own fights. They go to a temp folder that is swept when the
    /// app closes (and again when it next starts, since a crash never runs the
    /// first sweep), so nothing accumulates.
    pub keep_fights: bool,
}

impl Default for Profile {
    fn default() -> Self {
        Self {
            // Empty is not "off" — it resolves to the app's own data folder
            // (see [`Profile::effective_dir`]). The app has to keep this work
            // SOMEWHERE, so the question was never whether to write it, only
            // where; pointing this at a synced folder is what makes it reach a
            // second PC.
            dir: String::new(),
            // On, so that naming a directory is the ONLY step: a user who set
            // a folder and expected their work to be carried is not then let
            // down by a second switch they never saw.
            auto_backup: true,
            auto_restore: RESTORE_PROMPT.into(),
            backup_cooldown_minutes: 15,
            // On: an app that records fights and then throws them away on exit
            // is not what anyone expects from a replay archive. Switching it
            // off sends new fights to a temp folder that is wiped on exit.
            keep_fights: true,
        }
    }
}

/// The three [`Profile::auto_restore`] answers. Spelled once here; the
/// TypeScript twin reads the same strings off the config.
pub const RESTORE_PROMPT: &str = "prompt";
pub const RESTORE_SILENT: &str = "silent";
pub const RESTORE_NEVER: &str = "never";

/// How a restore should be offered on this machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RestoreMode {
    Prompt,
    Silent,
    Never,
}

impl Profile {
    /// Where this machine's work is kept: the configured folder, else
    /// `app_data` — the app's own data folder, which is where everything
    /// lived before this setting existed.
    ///
    /// It ALWAYS answers. "Off" is gone as a state: the
    /// work has to live somewhere regardless, so an empty field was never
    /// really "write nothing", only "write to the default place". Saying so
    /// out loud removes a whole class of `else { "no folder set" }` branches
    /// that each had to guess what off meant.
    ///
    /// `None` only when the platform gave us no app-data dir AND the user
    /// named nothing — a machine that cannot store anything at all.
    #[must_use]
    pub fn effective_dir(&self, app_data: Option<&Path>) -> Option<PathBuf> {
        let trimmed = self.dir.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
        app_data.map(Path::to_path_buf)
    }

    /// True when the folder is the app's own default rather than one the user
    /// picked — what the Settings row shows as "auto" and what tells a move
    /// prompt that there is no old folder worth naming.
    #[must_use]
    pub fn dir_is_default(&self) -> bool {
        self.dir.trim().is_empty()
    }

    /// [`Self::auto_restore`] as an enum. An unrecognised value (a
    /// hand-edited config, a typo) reads as `Prompt` rather than as silence:
    /// asking is always recoverable, loading without asking is not.
    #[must_use]
    pub fn restore_mode(&self) -> RestoreMode {
        match self.auto_restore.trim() {
            RESTORE_SILENT => RestoreMode::Silent,
            RESTORE_NEVER => RestoreMode::Never,
            _ => RestoreMode::Prompt,
        }
    }

    /// The backup cooldown as a duration in milliseconds.
    #[must_use]
    pub fn cooldown_ms(&self) -> i64 {
        i64::from(self.backup_cooldown_minutes) * 60_000
    }
}

/// One NAMED enemy — the one list behind the Enemy card's chips, the Stats
/// column's menu and Settings → Enemies. Either a
/// PLACED enemy (a starred stage or champion, re-read from the corpus every
/// time so it follows the game) or a NUMBERS enemy (a kind of enemy, stated
/// outright). Mirrors the TS `NamedEnemy` (`src/api.ts`).
///
/// `#[serde(default)]` is TOML's null, not tolerance: an `Option` that is
/// `None` writes no key, so reading one back needs a default. The loader's
/// migration (`migrate.rs`) is what turns an older shape into this one.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct NamedEnemy {
    /// Stable identity — a built-in's ("squishy", "sturdy", "tanky") or one
    /// minted when the user made it. Separate from `label` because the label
    /// is editable: renaming a built-in must not turn it into a deletable one.
    pub id: String,
    /// What the chip reads.
    pub label: String,
    /// Kept OUT of the optimizer's menus without being removed. Every enemy
    /// can be hidden; only a user's own can be deleted outright.
    pub hidden: bool,
    /// The place this enemy is read from; `None` for a numbers enemy.
    pub place: Option<FightPlace>,
    /// With a place: which wave; `None` = the whole stage (every wave).
    pub round: Option<i64>,
    /// With a place: ONE champion; `None` = the whole stage.
    pub who: Option<EnemyWho>,
    /// The stated numbers; `None` for a placed enemy.
    pub numbers: Option<EnemyNumbers>,
}

/// Which champion a placed enemy names — her type and where in the line-up
/// she stood (two of one type can share a wave). CAMELCASE on the wire, the
/// spelling the TS twin and the stage pick use.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct EnemyWho {
    pub hero_type_id: i64,
    pub slot: i64,
}

/// The numbers a named enemy states outright — the kind of enemy a build is
/// aimed at, rather than one champion at one moment. What it does NOT name
/// is left as the Enemy defaults have it.
///
/// SNAKE_CASE ON THE WIRE, like [`EnemyDefaults`] beside it — deliberately no
/// `rename_all`. The TypeScript twin reads `ignore_def` and `max_hp_cap`
/// straight off the config, and a camelCase rename here made serde fill both
/// from `#[serde(default)]` on every save: a renamed "Squishy" came back with
/// 0% Ignore DEF and no max-HP clamp, silently re-aiming every eHP scored
/// against it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct EnemyNumbers {
    pub hp: f64,
    pub def: f64,
    /// The target's ATK. 0 = not stated, which is what an ATK-comparison gate
    /// reads as its floor branch.
    pub atk: f64,
    pub level: i64,
    /// "boss" | "wave" | "pvp" — never empty (the loader
    /// reads an old empty "not chosen" as "wave", `migrate.rs`).
    pub kind: String,
    /// The target's Ignore DEF as an attacker, a FRACTION.
    pub ignore_def: f64,
    /// The target's SPEED, RESISTANCE and ACCURACY.
    ///
    /// These describe the ENEMY, exactly like `hp`/`def`/`atk` — they are NOT
    /// floors for our own champion. The Stats tab derives those from an
    /// enemy's numbers (their RES decides the accuracy we need, their SPD the
    /// speed that beats them), and that derivation is the user's to run by
    /// clicking the column; picking a target never writes our minima.
    ///
    /// `#[serde(default)]`: a config written before these existed reads 0,
    /// which is the same "not stated" every other enemy number uses.
    #[serde(default)]
    pub spd: f64,
    #[serde(default)]
    pub res: f64,
    #[serde(default)]
    pub acc: f64,
    /// Its clamp on max-HP-scaled damage, a FRACTION of its own max HP.
    /// `None` = no clamp, which is right for every wave and PvP target.
    pub max_hp_cap: Option<f64>,
    /// The same clamp stated in HP rather than as a share — the second cap
    /// shape (the Clan Boss's flat 75,000, the Chimera's 100,000–200,000 by
    /// tier). `None` = states no absolute cap.
    ///
    /// A target may be `kind: "boss"`, and a boss states its ceiling in ONE
    /// unit or the other. Without this field the Enemy-defaults card offered
    /// a flat-HP box whenever it was aimed at a boss-kind target and then
    /// threw away every number typed into it — the UI's `enemyDefaultsFor`
    /// (`src/optimizer/model.ts`, which is where that resolution lives; this
    /// side only carries the field) had no preset field to read and hardcoded
    /// `null`.
    #[serde(default)]
    pub max_hp_cap_flat: Option<f64>,
    /// Whether [`Self::max_hp_cap_flat`] clamps the INITIAL formula value
    /// rather than the finished hit — true only for the Chimera, the one cap
    /// family whose description says "Initial incoming damage" (SSOT
    /// `capsInitialDamage`). Carried here so a named enemy SAVED off a stage
    /// pick keeps the ordering; without it the round-trip through this store
    /// dropped the flag and the solver folded no Chimera cap at all.
    #[serde(default)]
    pub max_hp_cap_flat_is_initial: bool,
}

/// What the optimizer's Enemy card STARTS at, for a champion with no scenario
/// of its own yet (Settings → Enemy defaults).
///
/// A scenario the user has already edited is never touched by this: it only
/// fills a card that has not been set, so changing it re-aims new work without
/// rewriting old. Ignore DEF is the ENEMY's, as an attacker — it is what makes
/// your own DEF worth less, so it belongs to the target you are planning
/// against rather than to you.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct EnemyDefaults {
    /// Which NAMED enemy the defaults are aimed at — its id ("sturdy"), or
    /// empty for "None" / numbers typed by hand. Only a NUMBERS enemy can be
    /// the default: a placed one needs the corpus to resolve.
    ///
    /// This is the SETTING; the numbers below are a cache of what that enemy
    /// said when it was picked, written out in full so this side holds a
    /// complete fight without ever resolving the id. The UI resolves through
    /// it, so re-aiming an enemy re-aims the cards that start from it; typing
    /// over any field clears this back to empty.
    pub default_enemy: String,
    pub hp: f64,
    pub def: f64,
    /// What the target hits for. 0 = not stated.
    pub atk: f64,
    /// The target's own SPEED, RESISTANCE and ACCURACY.
    /// 0 = not stated, like `atk`. Cached from the aimed target
    /// exactly like every number here.
    #[serde(default)]
    pub spd: f64,
    #[serde(default)]
    pub res: f64,
    #[serde(default)]
    pub acc: f64,
    pub level: i64,
    /// "boss" | "wave" | "pvp" — never empty (the loader
    /// reads an old empty "not chosen" as "wave", `migrate.rs`).
    pub kind: String,
    /// The enemy's Ignore DEF as a FRACTION (0.25 = a Lethal set).
    pub ignore_def: f64,
    /// The target's clamp on damage that scales on ITS OWN max HP, as a
    /// FRACTION of that max HP — the boss "Almighty …" passives. `None` =
    /// no clamp, which is what a wave enemy or a PvP champion carries and
    /// what an unchosen kind must not invent.
    ///
    /// Absent from the config (the common case) means "follow the kind",
    /// and the UI fills it from the SSOT's per-kind default. It is stored
    /// only once the user overrides it, because the honest value is
    /// per-boss — 10% on the legacy roster, 5% on the Guardian-era one —
    /// and only they know which they fight.
    pub max_hp_cap: Option<f64>,
    /// The same clamp stated in HP rather than as a fraction — the second cap
    /// shape (SSOT `_maxHpDamageCapFlatComment`): the Demon Lord's flat
    /// 75,000, the Chimera's 100,000–200,000 by difficulty tier. `None` = the
    /// target states no absolute cap, and a boss states one shape or the
    /// other. Unlike [`Self::max_hp_cap`] there is no per-kind default to
    /// follow, because this number belongs to a NAMED boss rather than to a
    /// kind: absent means "none", never "look one up".
    #[serde(default)]
    pub max_hp_cap_flat: Option<f64>,
}

impl Default for EnemyDefaults {
    fn default() -> Self {
        // A starting target: an endgame
        // arena defender, which is what most builds are aimed at first — the
        // shipped "Squishy", by NAME as well as by numbers, so a fresh account
        // opens on a fight that has a name rather than on an anonymous set of
        // numbers that happens to match one.
        //
        // The NAME is what this side actually decides; the numbers beside it
        // are the cache the UI keeps filled, and the UI resolves through the
        // name (`default_enemy`) rather than reading them, so they can only be
        // seen by something that skips that resolution.
        //
        // Every number comes from `shared/app-consts.json` — the SAME symbols
        // `BUILT_IN_ENEMY_PRESETS["squishy"]` reads in `src/optimizer/model.ts`.
        // This was a hand-copied twin whose own comment said
        // "nothing checks it"; now re-aiming the shipped target moves both
        // languages at once. Note the stray-literal half of
        // `npm run check:events` scans EVENT NAMES only, so nothing yet stops
        // a future hand-copy of these numbers — read the symbol.
        //
        // No max-HP clamp: that default follows the kind, and a PvP champion
        // carries no such passive.
        Self {
            default_enemy: "squishy".into(),
            hp: app_consts::SQUISHY_HP,
            def: app_consts::SQUISHY_DEF,
            atk: app_consts::SQUISHY_ATK,
            spd: app_consts::SQUISHY_SPD,
            res: app_consts::SQUISHY_RES,
            acc: app_consts::SQUISHY_ACC,
            level: app_consts::SQUISHY_LEVEL,
            kind: "pvp".into(),
            ignore_def: app_consts::SQUISHY_IGNORE_DEF,
            max_hp_cap: None,
            // Nor an absolute one: no PvP champion states a cap in HP either.
            max_hp_cap_flat: None,
        }
    }
}

/// When the app shell's left nav gets out of the way.
///
/// A page that is a whole second application in a frame (the creator) wants
/// every pixel of width it can get, and the nav is 180 of them standing there
/// unused while someone works in it. Hidden, it is not gone: the app name in
/// the top-left corner is its hover target, and the nav flies back OVER the
/// page rather than pushing it, so nothing under it reflows on the way in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NavAutohide {
    /// The nav is always a column of the window.
    Never,
    /// It hides on the creator page only — the one screen that is another
    /// app and needs the width.
    Creator,
    /// It hides on every page.
    Always,
}

/// The look of the whole app: the colours its surfaces, text and accents wear.
/// Every theme keeps the gold molding of the skin; the colour-blind palette is
/// chosen apart from it and overrides good and bad in each.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    /// The deep navy the app has always worn.
    #[default]
    Navy,
    /// A softer, dimmer dark: slate instead of navy.
    Dusk,
    /// A warm light on parchment, the Sellfile Creator's light look.
    Parchment,
    /// A cool, grey-blue light.
    Mist,
}

/// Which palette tells good from bad (the Sellfile
/// Creator's three): the green / amber / red the app speaks in, or a set a
/// colour-blind eye can tell apart.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ColorBlind {
    /// The app's own green, amber and red.
    #[default]
    Normal,
    /// Okabe–Ito: blue, orange and vermilion (deuteranopia, protanopia).
    OkabeIto,
    /// Teal, orange and pink — no blue against yellow (tritanopia).
    Tritan,
}

/// The clock times and dates are written in. A chosen clock brings its
/// date order: 12-hour the US month first, 24-hour the day first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClockFormat {
    /// The app language's own.
    #[default]
    Language,
    H12,
    H24,
}

/// The separators numbers are written with, named by the thousands
/// separator: comma "1,234.5", dot "1.234,5", space "1 234,5" (a narrow
/// no-break space).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NumberStyle {
    /// The app language's own.
    #[default]
    Language,
    Comma,
    Dot,
    Space,
}

/// How the app looks, beside the language (Settings › Language & appearance).
/// A config from before the clock and the number format reads both as the
/// language's own (`serde(default)`): a new field, no old shape to migrate.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Appearance {
    pub theme: Theme,
    pub color_blind: ColorBlind,
    pub clock: ClockFormat,
    pub numbers: NumberStyle,
}

/// The app shell's left nav.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Nav {
    /// Which pages the nav hides itself on.
    pub autohide: NavAutohide,
    /// Whether the nav shows the key resources under its pages (off unless
    /// turned on; a config that never saved the switch shows none).
    pub resources: bool,
    /// The nav's resource figures the user hid, by their SSOT key (a game
    /// resource id, or the prefix a summed figure adds up). Empty unless
    /// asked; a key no figure has any more hides nothing.
    pub hidden_resources: Vec<String>,
}

/// How the lists with a selection behave (Champions, Gear, the pickers).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Selection {
    /// With Selected only on, how many seconds an unticked row stays before
    /// it leaves (0 = at once, at most 10).
    pub grace_seconds: u32,
}

impl Default for Selection {
    fn default() -> Self {
        Self { grace_seconds: app_consts::DEFAULT_SELECTION_GRACE_SECONDS }
    }
}

/// How every run paces its battles: a farm's, a routine's, the Battle
/// page's. Was `[farm] battle_gap_seconds`, end to start; not carried over.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BattleSettings {
    /// Seconds from one battle's start to the next one's (0 = no wait, at
    /// most 600).
    pub gap_seconds: u32,
}

impl Default for BattleSettings {
    fn default() -> Self {
        Self { gap_seconds: app_consts::DEFAULT_BATTLE_GAP_SECONDS }
    }
}

impl BattleSettings {
    /// The gap within the Settings field's bound: a hand-edited config
    /// cannot stall a run for longer.
    #[must_use]
    pub fn gap(&self) -> u32 {
        self.gap_seconds.min(app_consts::MAX_BATTLE_GAP_SECONDS)
    }
}

impl Default for Nav {
    fn default() -> Self {
        // A nav that vanishes is a nav a first-time user cannot find, so the
        // app opens with it standing still; hiding it is a choice.
        Self { autohide: NavAutohide::Never, resources: false, hidden_resources: Vec::new() }
    }
}

/// Newer versions of the app (`src-tauri/src/updates.rs`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Updates {
    /// The app asks for a newer version at its start and every few hours.
    pub check: bool,
    /// The version the user does not want offered again; a newer one is.
    pub skipped: String,
}

impl Default for Updates {
    fn default() -> Self {
        Self { check: true, skipped: String::new() }
    }
}

/// What the About box has already shown this user.
///
/// One string, and the two states that matter are told apart by its SHAPE
/// rather than by a second flag: empty means the box has never been opened
/// on this PC (a fresh install, so the README is what the user needs), and a
/// version that is not the running one means the app was updated since it was
/// last read (so the release notes are). Equal to the running version, the
/// box has nothing to announce and opens where it always did.
///
/// It is written the moment the box opens by itself, not when it closes: a
/// user who dismisses the notes without reading them has still been shown
/// them, and being shown the same thing on every start is worse than missing
/// it once.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct About {
    /// The app version whose release notes this user has been shown. Empty =
    /// never opened, which is what a first start looks like.
    pub seen_version: String,
}

/// Gear lists — how the artifacts / accessories quick filter behaves.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Gear {
    /// The two family buttons beside the gear filter act like radio buttons:
    /// picking one shows only that family. Off = each toggles on its own and
    /// both may be shown at once.
    pub family_exclusive: bool,
    /// The gear lists open showing the sellfile's verdict on every piece —
    /// all three at once (keep, sell, safeguarded), as if the three toggles
    /// had been pressed. Only a DEFAULT: the filter bar still turns them off
    /// per view, and turning them off is not a setting change.
    pub show_sfc_verdict: bool,
    /// The sell guard also holds pieces in a team's saved gear.
    pub guard_team_gear: bool,
}

impl Default for Gear {
    fn default() -> Self {
        // One at a time. Artifacts and accessories are
        // browsed one family at a time far more often than together, and the
        // two shown at once make the longer list the one you have to scroll
        // past to reach the other. From `shared/app-consts.json`: the screens
        // paint before the config lands, so the UI carries the same default
        // and the two must not be typed twice (SSOT #2).
        // The verdict shows out of the box: the Gear
        // screen is where keeping and selling is decided, and the creator's
        // answer is the whole reason the sellfile was uploaded. Both from
        // `shared/app-consts.json` — the screens paint before the config
        // lands, so the UI carries the same defaults (SSOT #2).
        Self {
            family_exclusive: app_consts::DEFAULT_GEAR_FAMILY_EXCLUSIVE,
            show_sfc_verdict: app_consts::DEFAULT_GEAR_SHOW_SFC_VERDICT,
            guard_team_gear: app_consts::DEFAULT_GEAR_GUARD_TEAM_GEAR,
        }
    }
}

/// SellfileCreator, embedded in the app.
///
/// SFC builds to a SINGLE self-contained HTML file (its `dist.app/index.html`,
/// shipped as `SellfileCreator.html`) — no external references at all — which
/// is why it can simply be framed rather than ported. The app carries it as a
/// bundled resource, so "is it installed" is not a question the user has to
/// answer; the setting only decides whether the page is OFFERED.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Sfc {
    /// Show the "Sellfile creator" entry above Settings in the sidebar. ON by
    /// default: the creator ships inside the app, and a
    /// bundled feature nothing offers is one nobody finds. The entry costs a
    /// row of nav; `autostart` is where the real cost would have been, and it
    /// is off.
    pub embed: bool,
    /// Open the creator's WebSocket port at app start.
    ///
    /// On by default, because the creator is a CLIENT: whoever opens it
    /// cannot also be expected to start a server first, so the app listens
    /// from boot and a creator opened at any moment finds someone
    /// answering. A listener with no client does no work and never touches
    /// the game — gear is read only on request.
    ///
    /// Turning it OFF is for people who do not make sellfiles and would
    /// rather the app bind no port at all (a local firewall prompt, a
    /// port-conflict with other software, or simply a smaller surface). It
    /// takes effect at the next app start — a listening socket is opened
    /// once at boot and is not re-bound while the app runs.
    pub serve: bool,
    /// Open the embedded creator in its SIMPLE mode (`?simple`) — the
    /// streamlined, preset-driven view where the note dialog is the whole UI
    /// and the rule builder, preview and header stay hidden.
    ///
    /// On by default: someone who opens the creator FROM this app wants a
    /// sellfile, not a rule editor, and the full builder is a second
    /// application's worth of surface to land in. The creator keeps its own
    /// escape hatch — its expert toggle — and remembers that choice per
    /// session, so this decides where a launch STARTS, not what it allows.
    ///
    /// It reaches the creator as a launch parameter, so it applies to the
    /// embedded page only (a separately installed creator has no launch URL
    /// of ours) and takes effect the next time that page opens.
    pub simple: bool,
    /// Build the creator's frame at app start rather than on the first visit,
    /// so it is already connected and holding its gear when the page opens.
    ///
    /// OFF by default: offer the page, do not pay for
    /// it until asked. This was on while `embed` was off, which made it
    /// unreachable — no page was offered, so nothing was ever warmed. Turning
    /// the sidebar entry on opened that gate for the first time, and a fresh
    /// install must not answer it by building a whole second application at
    /// every boot for a feature the user may never open.
    ///
    /// The price is paid by whoever wants it: the first visit waits through
    /// SFC's cold start, and this switch is how someone who uses the creator
    /// often buys that wait back.
    ///
    /// The frame is built HIDDEN — this never navigates anywhere. It follows
    /// `embed`, because a creator the sidebar does not offer has no page to
    /// warm up.
    pub autostart: bool,
    /// A creator opened as a file in a browser may connect. Off: to the port
    /// it looks the same as a web page that hides where it comes from.
    pub outside: bool,
}

impl Default for Sfc {
    fn default() -> Self {
        Self {
            // A bundled feature nothing offers is one nobody finds.
            embed: true,
            // Listening is the behavior the creator depends on; the toggle
            // exists to opt OUT.
            serve: true,
            // Opened from here, the creator is a way to get a sellfile —
            // the streamlined view is the one that answers that.
            // Its own expert toggle is the way back.
            simple: true,
            // Offer the page, do not pay for it until asked:
            // with `embed` now on, a preload would build a whole
            // second app at every boot for a feature the user may never open.
            autostart: false,
            outside: false,
        }
    }
}

/// How ONE champion list draws a champion. The three surfaces render the same
/// rows through the same component, so the shape is one enum, not three flags.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChampView {
    /// Portrait and short name only — the most champions per screen.
    Grid,
    /// Rows with sortable stat columns.
    Table,
    /// The full champion card: identity, worn gear and stats.
    Card,
}

/// Which of the game's three champion places roster lists start out showing.
/// A player who keeps a thousand champions in the reserve rarely wants them in
/// every picker, so this is the DEFAULT each filter opens with — the filter bar
/// still toggles all three per view.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Roster {
    /// The active collection.
    pub show_collection: bool,
    /// The Vault.
    pub show_vault: bool,
    /// The reserve vault (the engine's "Bathhouse").
    pub show_reserve: bool,
    /// Copies of one champion are told apart: a number in the name, and on a
    /// portrait with no name beside it.
    pub tell_copies: bool,
    /// What the Champions SCREEN opens as.
    pub view_champions: ChampView,
    /// What a champion PICKER (the dialog, the team builder's roster panel)
    /// opens as.
    pub view_picker: ChampView,
    /// What the TEAMS screen's member list opens as.
    pub view_teams: ChampView,
}

impl Default for Roster {
    fn default() -> Self {
        // Places: everything, so nothing silently goes missing before the user
        // has ever seen the setting.
        //
        // The views differ because the three surfaces answer different
        // questions, and one shared default served none of them well. The
        // Champions screen is where stats are compared, so it opens as the
        // table. A picker is asked "which champion?", and a wall of portraits
        // answers that fastest. The Teams screen is READING one saved team's
        // gear, which is what the card draws and neither other view can.
        Self {
            show_collection: true,
            show_vault: true,
            show_reserve: true,
            tell_copies: true,
            view_champions: ChampView::Table,
            view_picker: ChampView::Grid,
            view_teams: ChampView::Card,
        }
    }
}

/// How champion STATS are displayed app-wide — the
/// roster table, champion cards, gear panels.
///
/// eHP is only defined against an attacker: the same champion is worth very
/// different eHP to a Lethal-set hitter and to a bare one, because Ignore DEF
/// scales the DEF term. Every surface outside the optimizer has no Scenario to
/// read that from, so rather than each one silently assuming 0 (a defender's
/// best case, and never the fight anyone plans for), the assumption is stated
/// once here and every stat table uses it.
///
/// This is DISPLAY only. The optimizer keeps reading its Scenario's own Enemy
/// card — a run must score the fight the user configured, never a global
/// default.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct StatsDisplay {
    /// The attacker's Ignore DEF assumed when showing eHP, as a FRACTION
    /// (0.0 = an attacker with none, 0.25 = a Lethal set). Clamped to 0..1 on
    /// read, so a hand-edited config file cannot produce a negative or
    /// impossible mitigation.
    pub assumed_ignore_def: f64,
    /// How often the quoted ACCURACY should LAND a debuff, as a fraction.
    ///
    /// Stored as typed; the UI holds both figures to the band the landing
    /// curve can reach (`DEBUFF_CHANCE_BAND` in the optimizer model, derived
    /// from the SSOT curve) when it reads them, so a hand-edited value cannot
    /// put a NaN beside a stat.
    pub debuff_land_chance: f64,
    /// How often the quoted RESISTANCE should RESIST one, as a fraction.
    ///
    /// Separate from the landing figure and lower by default,
    /// because the curve is not symmetric: 95% landing costs ~14
    /// accuracy over their resistance, while 95% resisting costs ~148
    /// resistance over their accuracy. 90% is the point where resistance is
    /// still a stat you can actually reach.
    pub debuff_resist_chance: f64,
    /// The Souls view calls a soul probably spare when no other copy of the
    /// champion fought in a recorded battle within this many days.
    /// A config stored without it reads the shipped default.
    pub spare_soul_days: u32,
}

impl Default for StatsDisplay {
    fn default() -> Self {
        // Zero: the honest "no assumption" starting point, and the number
        // every stat table already showed implicitly before this existed —
        // so turning the setting on changes nothing until it is set.
        Self {
            assumed_ignore_def: 0.0,
            debuff_land_chance: 0.95,
            debuff_resist_chance: 0.90,
            spare_soul_days: app_consts::DEFAULT_SPARE_SOUL_DAYS,
        }
    }
}

impl StatsDisplay {
    /// The assumed Ignore DEF, guaranteed to be a usable fraction.
    #[must_use]
    pub fn ignore_def(&self) -> f64 {
        self.assumed_ignore_def.clamp(0.0, 1.0)
    }
}

/// How the arena legs learn their chances from past battles (an old meta must stop deciding). App-wide, on the Settings
/// screen; the arena log itself is never rewritten by these, but for
/// `count_test_battles`, which each account's log takes on at its next read.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ArenaLearning {
    /// A battle's weight halves every this many days; 0 = it never fades.
    pub fade_days: u32,
    /// Battles older than this many days count nothing; 0 = all count. A
    /// Live Arena enemy's card reads the same battles.
    pub learn_from_days: u32,
    /// An enemy's power moved by this many percent since we met them: a
    /// regear (shared/app-consts.json, DEFAULT_ARENA_REGEAR_PCT).
    pub regear_pct: u32,
    /// The day the meta changed, `YYYY-MM-DD` (UTC), set by hand; empty =
    /// none. A battle before it counts `meta_share_pct` of what it would.
    /// Untouched, it reads the fixed DEFAULT_ARENA_META_CHANGED_ON and never
    /// moves on its own.
    pub meta_changed_on: String,
    /// The share, in percent, a battle before `meta_changed_on` still counts;
    /// 0 = those battles stop counting.
    pub meta_share_pct: u32,
    /// Siege test battles (a clan member's defence, before the Siege starts)
    /// teach the win chance; false = they are left out (app-wide, like the rest of this card).
    pub count_test_battles: bool,
}

impl Default for ArenaLearning {
    fn default() -> Self {
        // shared/app-consts.json says why three weeks; the replay script
        // reads the same spelling.
        Self {
            fade_days: app_consts::DEFAULT_ARENA_FADE_DAYS,
            learn_from_days: app_consts::DEFAULT_ARENA_LEARN_FROM_DAYS,
            regear_pct: app_consts::DEFAULT_ARENA_REGEAR_PCT,
            meta_changed_on: app_consts::DEFAULT_ARENA_META_CHANGED_ON.to_owned(),
            meta_share_pct: app_consts::DEFAULT_ARENA_META_SHARE_PCT,
            count_test_battles: false,
        }
    }
}

/// How the board model learns, and how long the BEST step may try moves.
/// App-wide, on Settings › Battle; the fight archive
/// itself is never rewritten by these.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BattleModel {
    /// A fight's weight halves every this many days; 0 = it never fades.
    pub fade_days: u32,
    /// Fights older than this many days count nothing; 0 = all count.
    pub learn_from_days: u32,
    /// Weights set by hand, by kind and feature (`pve.ours.hp`,
    /// `src/boardModel.ts`); one set here stands in for the learned one, a
    /// feature not named is learned.
    pub weights: std::collections::BTreeMap<String, f64>,
    /// How long the BEST step may try moves on one turn where it does not
    /// aim for the most damage, in milliseconds; a look for damage takes its
    /// setup's (`BestSetup::budget_ms`). A setting of its own, not
    /// the earlier `best_budget_ms` or `turn_budget_ms`: those fall away
    /// unread, everyone starts at the default (no
    /// migration).
    pub pve_budget_ms: u32,
    /// The setups the user made (`BestSetup`); the two the app ships live in
    /// `src/bestSetups.ts`, never here. The damage search was one setting
    /// before (`damage`): it falls away unread (no
    /// migration, everyone starts on a shipped setup).
    pub setups: Vec<BestSetup>,
    /// The id of the setup Best move plays by, app-wide; "" or an id no
    /// longer here: the shipped default.
    pub setup: String,
    /// Setups kept out of the brain button's menu, by id (a shipped one too).
    pub hidden_setups: Vec<String>,
    /// Best move's search trees kept with each fight (`BestTrees`).
    pub trees: BestTrees,
}

/// A saved Best move setup (Settings › Best move): how
/// long Best move may try skill casts on one turn, and how it searches where
/// it aims for the most damage. Picked app-wide from the brain button's menu.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BestSetup {
    pub id: String,
    pub name: String,
    /// How long the BEST step may try moves on one turn, in milliseconds.
    pub budget_ms: u32,
    /// How BEST searches where it aims for the most damage
    /// (`src/bestMove.ts`, `damageSearch`).
    pub damage: BestDamage,
}

impl Default for BestSetup {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            budget_ms: app_consts::DEFAULT_BEST_BUDGET_MS,
            damage: BestDamage::default(),
        }
    }
}

/// Best move's search trees (Settings › Best move):
/// with `record`, every live turn's search is kept with its fight
/// (`src-tauri/src/search_tree.rs`) as it ran; with `deeper` too, a damage
/// search runs again without the time per turn and a level deeper, to show
/// what the time cut off (`docs/best-step.md`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct BestTrees {
    pub record: bool,
    pub deeper: bool,
}

impl Default for BattleModel {
    fn default() -> Self {
        Self {
            fade_days: app_consts::DEFAULT_BOARD_FADE_DAYS,
            learn_from_days: app_consts::DEFAULT_BOARD_LEARN_FROM_DAYS,
            weights: Default::default(),
            pve_budget_ms: app_consts::DEFAULT_PVE_BUDGET_MS,
            setups: Vec::new(),
            setup: String::new(),
            hidden_setups: Vec::new(),
            trees: BestTrees::default(),
        }
    }
}

/// How BEST searches aiming for the most damage (Settings › Best move; what each does: `docs/best-step.md`). The defaults are
/// what measured best on a Demon Lord copy and live.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BestDamage {
    /// Every skill cast is tried at least this many casts of ours deep, even
    /// past the time per turn.
    pub min_depth: u32,
    /// No deeper than this many casts of ours, even with time left; 0 = as
    /// deep as the time allows.
    pub max_depth: u32,
    /// What is played past a line's last cast to judge it.
    pub leaf: DamageLeaf,
    /// How far: turns of ours (`greedy`), or every unit's moves (`ai`).
    pub leaf_n: u32,
    /// What a line is judged by.
    pub score: DamageScore,
    /// How many casts of the line chosen are played before the next search.
    pub follow: u32,
    /// `follow` counts back from the line's end instead:
    /// a line 10 casts deep with `follow` 3 plays 7; at least 1.
    pub follow_from_end: bool,
    /// Cut lines whose bound cannot beat the best one found.
    pub cut: bool,
    /// The cut's margin: above 1 cuts less.
    pub slack: f64,
}

impl Default for BestDamage {
    fn default() -> Self {
        Self {
            min_depth: 1,
            max_depth: 0,
            leaf: DamageLeaf::Greedy,
            leaf_n: 2,
            score: DamageScore::Pace,
            follow: 1,
            follow_from_end: false,
            cut: false,
            slack: 1.0,
        }
    }
}

/// What is played past a damage line's last cast (`BestDamage::leaf`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DamageLeaf {
    None,
    Ai,
    Greedy,
}

/// What a damage line is judged by (`BestDamage::score`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DamageScore {
    Dealt,
    Expected,
    /// What a line dealt beyond the team's own pace in the same battle time
    /// (`src/bestMove.ts` paceWorth).
    Pace,
}

/// Optimizer search behavior — app-wide (how a run
/// ENDS is app behavior, not per-champion scoring config; lives on the
/// Settings screen with everything else in this file).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Optimizer {
    /// How many of the best builds each run keeps for the results list.
    /// Stored as `results_shown`: the old `top_n` (default ten) is dropped
    /// by the loader so everyone gets the new default (`migrate.rs`).
    pub results_shown: usize,
    /// A converged run stops itself (presses its own green Finish).
    pub auto_finish: bool,
    /// Quiet seconds (no better build during the full search) after which
    /// a run counts as converged.
    pub converge_seconds: u32,
    /// CPU cores the exhaustive search may use. `0` = auto, which is every
    /// core the machine reports MINUS ONE — see
    /// [`auto_cores`]. The ghost potentials and the search split
    /// across them. This trades machine responsiveness against proving speed
    /// and never against WHAT a run proves.
    pub threads: usize,
    /// How many past runs the optimizer's history keeps per account (the
    /// list beside the champion picker — every run that was not cancelled
    /// within its first seconds, results included). The store applies the cap
    /// only when a run is ADDED or the list is READ, never when this number is
    /// saved: the Settings screen autosaves per keystroke, and "1000" typed
    /// digit by digit passes through 1 and 10 on the way.
    pub history_runs: usize,
    /// How many UNNAMED teams — drafts the Optimizer stored in order to run
    /// them — the app keeps when nothing is using them.
    /// One that is the Optimizer's subject, sits in the run
    /// queue or is worn by a team is kept whatever its age; beyond that
    /// the oldest go when the Optimizer stores a new one. `0` keeps none.
    /// Applied by the frontend at that moment only, never as the number is
    /// typed — the same reason as `history_runs`.
    pub unnamed_teams_kept: usize,
}

impl Default for Optimizer {
    fn default() -> Self {
        Self {
            results_shown: app_consts::DEFAULT_RESULTS_SHOWN,
            auto_finish: true,
            converge_seconds: app_consts::DEFAULT_CONVERGE_SECONDS,
            // Auto — every core but one (see `auto_cores`). The control
            // exists for going lower still, or for claiming the last core.
            threads: 0,
            history_runs: 1000,
            unnamed_teams_kept: app_consts::DEFAULT_UNNAMED_TEAMS_KEPT,
        }
    }
}

impl Optimizer {
    /// The worker count a run actually uses: the configured value clamped to
    /// what the machine has, with `0` (auto) resolved by [`auto_cores`]. The
    /// one place "auto" is resolved — the settings UI shows the same number
    /// through the `cpu_cores` command.
    pub fn effective_threads(&self) -> usize {
        if self.threads == 0 {
            auto_cores()
        } else {
            self.threads.clamp(1, available_cores())
        }
    }
}

/// Cores this machine reports (never 0 — a failed read means "assume one",
/// which is the safe direction: the search stays single-threaded).
pub fn available_cores() -> usize {
    std::thread::available_parallelism().map_or(1, |n| n.get())
}

/// Now, in epoch milliseconds (0 on a clock before 1970) — the one clock
/// every stored row and every timestamp of every crate is stamped by.
pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// One day in milliseconds.
pub const DAY_MS: i64 = 86_400_000;

/// What "auto" means: every core but one.
///
/// A search that claims EVERY core leaves the machine — this app's own UI
/// included — fighting the solver for a scheduler slot, and a run is
/// something the user sits and watches. Holding one back costs a fraction of
/// the throughput and keeps the box answering.
///
/// Never 0: a single-core machine still gets its one worker, because the
/// floor is a running search rather than an idle one.
pub fn auto_cores() -> usize {
    available_cores().saturating_sub(1).max(1)
}

// The shipped port defaults — generated from `shared/app-consts.json`, the
// one spelling the UI, the plugin and the scripts share (`npm run gen:events`).
mod app_consts;
pub use app_consts::{
    ACCOUNT_FILE_KIND, ACCOUNT_PARAM, ACCOUNT_WINDOW, ARENA_LOG_FAMILY, BRIDGE_KEY_FILE,
    BRIDGE_KEY_HEADER, BRIDGE_MAX_BATCH_OPS, BRIDGE_STAMP_FILE, CALL_EVENT_ROOT_PREFIX,
    CHAT_WINDOW, CONDITION_TEMPLATES_FAMILY, COPY_NUMBERS_FAMILY, DEFAULT_AGENT_PORT,
    DEFAULT_BATTLE_GAP_SECONDS, DEFAULT_BRIDGE_PORT, DEFAULT_FARM_HISTORY_KEEP_DAYS,
    DEFAULT_MAX_ARCHIVE_MB, DEFAULT_MAX_ARENA_FIGHTS, DEFAULT_MAX_FIGHTS,
    DEFAULT_ROUTINE_LOG_KEEP_DAYS, DEFAULT_RUN_STOP_AFTER_MISSES, DEFAULT_RUN_TIMES,
    DEFAULT_SEARCH_MINUTES, DEFAULT_SELECTION_GRACE_SECONDS, DEFAULT_SFC_PORT,
    DEFAULT_UNNAMED_TEAMS_KEPT, DEFAULT_USAGE_KEEP_DAYS, FARMS_FAMILY, FARM_GEAR_FAMILY,
    FARM_RUNS_FAMILY, FIGHT_PARAM, FILTERS_FAMILY, FOOD_SETTINGS_FAMILY, GAME_ART_SCHEME,
    ICON_KIND_ART, ICON_KIND_ARTIFACT, ICON_KIND_EFFECT, ICON_KIND_HERO, ICON_KIND_ITEM,
    ICON_KIND_MARKER, ICON_KIND_RESOURCE, ICON_KIND_SHARD, ICON_KIND_SKILL, LEG_LOG_FAMILY,
    MAIN_WINDOW, MAX_SELECTION_GRACE_SECONDS, MODULE_API, NOT_SCOREABLE_FIXED,
    NOT_SCOREABLE_NONLINEAR, NOT_SCOREABLE_NO_ALT_CAPTURE, NOT_SCOREABLE_NO_DAMAGE,
    NOT_SCOREABLE_PASSIVE, NOT_SCOREABLE_SINKS, NOT_SCOREABLE_UNRESOLVED, NOT_SCOREABLE_ZERO,
    OLD_APP_NAME, PACE_OF_PARAM, PACE_WINDOW, PIECE_GONE, PROFILE_BUNDLE_KIND, ROSTER_FAMILY,
    ROUTINES_FAMILY, SEARCH_TREE_WINDOW, SELLFILE_FAMILY, SFC_STORAGE_PREFIX, TEAM_FILE_KIND,
    TIE_TOLERANCE_MAX_PCT, VAULT_FAMILY, VAULT_POOL_ACCESSORY, VAULT_POOL_GEAR, WINDOW_PARAM,
};

// The user-facing messages this backend produces — generated from
// `shared/app-messages.json` (`npm run gen:messages`). Rust returns a KEY and
// its values; the UI translates. See the module's own header for why.
pub mod app_messages;
pub use app_messages::UiMsg;
mod link_msg;
pub use link_msg::{cannot_save, err_msg, internal, link_msg, link_rejection};

/// Network ports (all configurable so a conflict can be worked around).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Ports {
    /// In-game bridge HTTP port (the plugin listens, the app connects).
    pub bridge: u16,
    /// SellfileCreator WebSocket server port.
    pub sfc: u16,
    /// The agent endpoint (MCP + the local model's OpenAI door), `[agent]`.
    pub agent: u16,
}

impl Default for Ports {
    fn default() -> Self {
        Self { bridge: DEFAULT_BRIDGE_PORT, sfc: DEFAULT_SFC_PORT, agent: DEFAULT_AGENT_PORT }
    }
}

/// Agent access: an MCP server inside the app, so Claude Code,
/// Cursor, VS Code, Codex or our own chat window can drive every app
/// function — and, behind its own switches, our own data and the game.
///
/// OFF by default, and each switch below grants strictly more. The token is
/// generated on this machine and never travels (see `profile::shareable_config`):
/// localhost is not authentication — any page in any browser can POST to a
/// local port — so every request must carry it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Agent {
    /// Listen on `ports.agent` at all. Off = no socket, nothing to reach.
    pub enabled: bool,
    /// Offer the AI chat window (the sidebar entry, the card's button). OFF by
    /// default. Safety was never
    /// the question — the chat reaches the app through an in-process command,
    /// never through the socket above, so it needs no door open to the
    /// outside. What it costs is a nav row and a second window on a fresh
    /// install, for a feature most users never ask for; whoever wants it
    /// turns it on.
    ///
    /// Spelled `ai_chat` rather than `chat`: the rename is
    /// what carries the new default to installs that already had the old key
    /// (`migrate::ai_chat_starts_off` drops it), and it says which kind of
    /// chat this is — the file also has `[sfc]`, and "chat" alone read like
    /// a messaging feature.
    pub ai_chat: bool,
    /// The bearer token every request must present. Empty until first
    /// enabled; the app fills it then (`agent_token_ensure`) and Settings
    /// shows it with a Regenerate.
    pub token: String,
    /// Tools that change OUR data (presets, teams, tags, config). Undoable
    /// through the profile backup, so they do not ask — except a deletion,
    /// which asks the AGENT'S client (MCP elicitation) when it can be asked.
    pub allow_write: bool,
    /// Tools that change the GAME (sell, equip, upgrade, open a screen, start
    /// a fight). ALWAYS confirmed by a human: the agent's client when it
    /// supports elicitation, else the app's own dialog.
    pub allow_game: bool,
    /// Raw `/inspect` reads by game path. Read-only, but a dump can be huge
    /// and the paths are game internals, so it is its own switch.
    pub allow_bridge_inspect: bool,
    /// The chat's OTHER brain: an OpenAI-shaped chat API (OpenAI, OpenRouter,
    /// Ollama, LM Studio…) instead of the local model. The base URL up to
    /// `/v1` (`http://localhost:11434/v1`); empty = not set up. The key never
    /// travels (this whole section stays out of the profile bundle) and
    /// never reaches the webview: Rust makes the request (`llm_request`).
    pub api_url: String,
    pub api_key: String,
    /// The model name that API expects (`gpt-4.1-mini`, `llama3.1`).
    pub api_model: String,
    /// The context window the chat budgets that model at, in tokens — the
    /// API does not say, so the user does.
    pub api_context: u32,
}

impl Default for Agent {
    fn default() -> Self {
        Self {
            enabled: false,
            ai_chat: false,
            token: String::new(),
            allow_write: false,
            allow_game: false,
            allow_bridge_inspect: false,
            api_url: String::new(),
            api_key: String::new(),
            api_model: String::new(),
            api_context: 32768,
        }
    }
}

/// Battle-replay recorder settings.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Recorder {
    /// How many past fights to keep ON DISK in the fight archive (oldest
    /// dropped beyond this, files and index row together). Memory holds only
    /// the recent few — see `fightarchive::MEMORY_FIGHTS`; everything else
    /// resolves by loading its file, so this number is an ARCHIVE depth, not
    /// a memory cost.
    ///
    /// Enforced when a fight is archived and when the archive list is opened,
    /// never while this number is being edited (it autosaves per keystroke,
    /// so "500" passes through 5 and 50 on the way).
    pub max_fights: usize,
    /// The same count cap for ARENA battles (SSOT `areas.pvpAreas`), which
    /// `max_fights` then does not count — see `DEFAULT_MAX_ARENA_FIGHTS`.
    pub max_arena_fights: usize,
    /// Disk budget for the archive, in MEGABYTES. The count cap alone does not
    /// bound size — a fight is anywhere from a few KB to megabytes depending on
    /// how long it ran — so 50 000 of them is an unknown number of gigabytes.
    /// Whichever cap binds first wins, oldest dropped either way. 0 = no byte
    /// cap (count only).
    pub max_archive_mb: u64,
    /// Days the usage record (when a piece or champion was last used) keeps
    /// one a sync no longer finds, before forgetting it.
    pub usage_keep_days: u32,
    /// Days the Routine page's log keeps what each step said.
    pub routine_log_keep_days: u32,
    /// Days the Farm page's History keeps a run and the gear it brought in.
    pub farm_history_keep_days: u32,
}

impl Default for Recorder {
    fn default() -> Self {
        // Deep by design: understanding a skill interaction takes a dozen real
        // examples. The count is generous and the BYTE budget is what actually
        // keeps that honest on a real disk.
        Self {
            max_fights: app_consts::DEFAULT_MAX_FIGHTS,
            max_arena_fights: app_consts::DEFAULT_MAX_ARENA_FIGHTS,
            max_archive_mb: app_consts::DEFAULT_MAX_ARCHIVE_MB,
            usage_keep_days: app_consts::DEFAULT_USAGE_KEEP_DAYS,
            routine_log_keep_days: app_consts::DEFAULT_ROUTINE_LOG_KEEP_DAYS,
            farm_history_keep_days: app_consts::DEFAULT_FARM_HISTORY_KEEP_DAYS,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Paths {
    /// Game install "build" dir (contains Raid.exe). Empty = auto-locate.
    pub game_dir: String,
    /// The launcher executable (PlariumPlay.exe) — what a cold start spawns.
    /// Empty = the default under LOCALAPPDATA. Independent of `game_dir`: a
    /// game moved elsewhere still starts through the launcher that installed
    /// it, and one launcher can own several installs.
    pub launcher_exe: String,
    /// BepInEx runtime bundle for the inject mode. Empty = default under LOCALAPPDATA.
    pub bundle_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
#[derive(Default)]
pub struct Launch {
    pub mode: LaunchMode,
    /// Bring the game up by ourselves at app start when no bridge answers.
    ///
    /// OFF by default, and deliberately: starting Raid is the single most
    /// disruptive thing this app can do without being asked. It kills any
    /// running launcher, takes over the screen for a minute or two, and
    /// someone who opened this app to read their roster or edit a sellfile
    /// did not ask for a game. So it is opt-in, for the user whose every
    /// session ends up in the game anyway and who would rather not click
    /// twice.
    ///
    /// A game already running without a bridge is ATTACHED to rather than
    /// restarted — the same order the offline card's two buttons offer, and
    /// the reason this is one setting and not two: whichever gets there is
    /// "the bridge is up", and nobody wants their open game killed for the
    /// sake of a cleaner start.
    pub autostart: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[derive(Default)]
pub enum LaunchMode {
    /// Inject into a stock Raid.exe at runtime; nothing in the game folder.
    /// The default, and the only mode available in release builds.
    #[default]
    Inject,
    /// BepInEx loader in the game folder. A DEV-ONLY fast path (e.g. to read data
    /// quickly against a new game version); never available in release builds —
    /// see [`Config::effective_launch_mode`].
    Doorstop,
}

/// THE atomic file write — every file the app replaces goes through here, so
/// each gets the same guarantees: a reader only ever finds the old file or
/// the whole new one, never half of it.
///
/// - Staged in a temp file beside `path` named `<name>.<pid>.<seq>.tmp`: the
///   process and a counter, so two writes in flight to one destination never
///   share a staging file and rename a mixture into place. It ends in `.tmp`,
///   so no scan for the real extension picks it up.
/// - Flushed to the disk BEFORE the rename: otherwise a power cut can leave
///   the renamed entry pointing at bytes that never reached it.
/// - A REPLACING rename (MoveFileExW with MOVEFILE_REPLACE_EXISTING on
///   Windows, `rename(2)` on unix), so the destination is never absent.
///   A sync client or a virus scanner can hold a file for a moment, which
///   fails the write ("access denied" under iCloud or OneDrive); the whole
///   write is retried up to [`SAVE_RETRIES`] times, 0.1 s doubling to 1.6 s
///   (about 3 s in all), before the error goes back to the caller.
/// - A missing parent folder is made on the first write that finds it
///   missing, not stat-ed before every write.
/// - The temp is removed on every failure path, so failed writes never pile
///   up beside the file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut tries = 0;
    loop {
        let once = match write_atomic_in_place(path, bytes) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let Some(parent) = path.parent() else { return Err(e) };
                std::fs::create_dir_all(parent)?;
                write_atomic_in_place(path, bytes)
            }
            other => other,
        };
        match once {
            Err(e) if tries < SAVE_RETRIES && e.kind() != std::io::ErrorKind::NotFound => {
                tries += 1;
                log::debug!("save of {} retried ({tries}): {e}", path.display());
                std::thread::sleep(std::time::Duration::from_millis(100 << (tries - 1)));
            }
            other => return other,
        }
    }
}

/// How often a failed save is tried again (`write_atomic`).
pub const SAVE_RETRIES: u32 = 5;

fn write_atomic_in_place(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".{}.{seq}.tmp", std::process::id()));
    let tmp = path.with_file_name(name);
    let staged = (|| {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        std::fs::rename(&tmp, path)
    })();
    if staged.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    staged
}

/// A file's length and last write time: what tells, without reading it,
/// whether a file is still the one a stamp (or a cache) was made from.
/// The one such mark — the bridge stamp, the fight archive's held index and
/// the profile's sync-copy memory all compare files by it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileMark {
    pub len: u64,
    /// Milliseconds since the epoch; 0 when the platform has no write time.
    pub mtime_ms: u64,
}

impl FileMark {
    pub fn of(path: &Path) -> std::io::Result<FileMark> {
        let meta = std::fs::metadata(path)?;
        let mtime_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::SystemTime::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        Ok(FileMark { len: meta.len(), mtime_ms })
    }
}

/// Copies an unreadable config aside as `<name>.broken-<ms>` before the
/// defaults take over: the next save writes the defaults over the original,
/// and without the copy the user's settings would be gone for good.
fn keep_broken(path: &Path) {
    let ms = now_ms();
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".broken-{ms}"));
    let aside = path.with_file_name(name);
    match std::fs::copy(path, &aside) {
        Ok(_) => log::warn!("config: the unreadable file was kept as {}", aside.display()),
        Err(e) => log::warn!("config: the unreadable file could not be kept aside: {e}"),
    }
}

/// What the config's migrations moved OUT of the file, for the caller to
/// place in the document it now belongs to (`Config::load_moving`).
#[derive(Debug, Default)]
pub struct Moved {
    /// The saved filters, as the file held them (an array of
    /// tables): they belong to an account now (the store's
    /// [`FILTERS_FAMILY`]).
    pub filter_presets: Option<toml::Value>,
}

impl Moved {
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.filter_presets.is_none()
    }
}

impl Config {
    /// Loads the config from `path`, falling back to defaults (with a warning) if
    /// it is missing or unparseable — a bad edit never bricks the app.
    ///
    /// THE loader, and the one place an older shape of the file is met: the
    /// raw value runs every migration step (`migrate.rs`) before it becomes a
    /// `Config`, and a migrated file is written back in the live shape so the
    /// next read has nothing to do (docs/stored-data.md, "Legacy is resolved where data
    /// is READ").
    pub fn load(path: &Path) -> Config {
        Self::load_moving(path).0
    }

    /// [`Config::load`], also handing out what a migration step moved OUT of
    /// the file into another document ([`Moved`]). While something moved,
    /// the file is NOT written back here: the caller places it first and
    /// then saves, so a failed placement leaves it in the file for the next
    /// start rather than nowhere.
    pub fn load_moving(path: &Path) -> (Config, Moved) {
        let Ok(text) = std::fs::read_to_string(path) else {
            return (Config::default(), Moved::default());
        };
        let mut raw: toml::Value = match toml::from_str(&text) {
            Ok(v) => v,
            Err(e) => {
                log::warn!("config at {} is invalid ({e}); using defaults", path.display());
                keep_broken(path);
                return (Config::default(), Moved::default());
            }
        };
        let had_filters = raw.get("filter_presets").is_some();
        let moved = Moved { filter_presets: migrate::take_filter_presets(&mut raw) };
        // An empty list taken out moved nothing, but the file still changed.
        let migrated = migrate::run(&mut raw) | had_filters;
        let cfg: Config = match raw.try_into() {
            Ok(cfg) => cfg,
            Err(e) => {
                log::warn!("config at {} is invalid ({e}); using defaults", path.display());
                keep_broken(path);
                return (Config::default(), Moved::default());
            }
        };
        if migrated && moved.is_empty() {
            if let Err(e) = cfg.save(path) {
                log::warn!(
                    "config at {} migrated but could not be written back: {e}",
                    path.display()
                );
            }
        }
        (cfg, moved)
    }

    /// Writes the config back to `path` (used by the settings UI).
    ///
    /// Skipped when the file already says exactly this — the settings page
    /// saves per change, and most of those saves change nothing on disk.
    /// Otherwise ATOMIC: staged beside the file, flushed, then renamed over
    /// it, so a crash mid-write leaves the old settings rather than half a
    /// file that the next start would read as invalid.
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        let text = toml::to_string_pretty(self)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        if std::fs::read_to_string(path).is_ok_and(|current| current == text) {
            return Ok(());
        }
        write_atomic(path, text.as_bytes())
    }

    /// The game build dir: the configured value, else auto-located.
    pub fn effective_game_dir(&self) -> Option<PathBuf> {
        if !self.paths.game_dir.trim().is_empty() {
            return Some(PathBuf::from(self.paths.game_dir.trim()));
        }
        locate_game_build()
    }

    /// The launcher executable: the configured value, else the LOCALAPPDATA
    /// default. Always a path (never auto-*searched*) — unlike the game build
    /// dir, whose folder name moves between launcher versions, this one has a
    /// fixed home, so a miss is worth reporting rather than hunting for.
    pub fn effective_launcher_exe(&self) -> PathBuf {
        if !self.paths.launcher_exe.trim().is_empty() {
            return PathBuf::from(self.paths.launcher_exe.trim());
        }
        default_launcher_exe()
    }

    /// The launch mode actually used. Release builds are **inject-only** —
    /// doorstop is a dev-only fast path and is forced to inject when
    /// `debug_assertions` is off (i.e. in `--release` / `tauri build`), so a
    /// shipped build can never load a doorstop into the game folder.
    pub fn effective_launch_mode(&self) -> LaunchMode {
        if cfg!(debug_assertions) {
            self.launch.mode
        } else {
            LaunchMode::Inject
        }
    }

    /// The runtime bundle dir: the configured value, else the LOCALAPPDATA default.
    pub fn effective_bundle_dir(&self) -> PathBuf {
        if !self.paths.bundle_dir.trim().is_empty() {
            return PathBuf::from(self.paths.bundle_dir.trim());
        }
        default_bundle_dir()
    }
}

/// Installs the commented default config at `path` if it does not exist yet.
/// Never overwrites an existing file, so user edits survive updates. Returns
/// `true` if it wrote a fresh default.
pub fn ensure(path: &Path) -> std::io::Result<bool> {
    if path.exists() {
        return Ok(false);
    }
    write_atomic(path, DEFAULT_TOML.as_bytes())?;
    log::info!("wrote default config to {}", path.display());
    Ok(true)
}

/// Default runtime-bundle location, `%LOCALAPPDATA%\ruestmeister\bridge-runtime`.
pub fn default_bundle_dir() -> PathBuf {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    PathBuf::from(local).join("ruestmeister").join("bridge-runtime")
}

/// Default launcher location, `%LOCALAPPDATA%\PlariumPlay\PlariumPlay.exe`.
pub fn default_launcher_exe() -> PathBuf {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    PathBuf::from(local).join(LAUNCHER_DIR).join(LAUNCHER_EXE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_bridge_key_is_spelled_alike() {
        assert_eq!(gamelink::key::FILE, app_consts::BRIDGE_KEY_FILE);
        assert_eq!(gamelink::key::HEADER, app_consts::BRIDGE_KEY_HEADER);
    }

    /// A config file written before a section existed must keep loading — the
    /// file is installed once and never overwritten, so every section has to
    /// tolerate being absent.
    #[test]
    fn a_config_without_the_sfc_section_still_loads() {
        let old: Config = toml::from_str("[ports]\nbridge = 42790\n").expect("old config loads");
        // `serve` and `simple` are what PROVE the section went through the
        // hand-written Default: both ship true, so `bool`'s zero would read
        // false and this would fail. `embed` ships true as well but tells us
        // less on its own — a derive-defaulted bool could never produce it.
        assert!(old.sfc.serve, "a file written before the toggle existed keeps the feed listening");
        assert!(old.sfc.simple, "and opens the creator in its streamlined view");
        assert!(old.sfc.embed, "a file that never heard of [sfc] is offered the page");
        assert!(!old.sfc.autostart, "but pays no cold start for it");
    }

    /// A config from before themes wears today's look, and a chosen theme
    /// round-trips in its wire spelling.
    #[test]
    fn the_theme_defaults_to_navy() {
        let old: Config =
            toml::from_str("[appearance]\ncolor_blind = \"tritan\"\n").expect("old config loads");
        assert_eq!(old.appearance.theme, Theme::Navy);
        let mut cfg = Config::default();
        cfg.appearance.theme = Theme::Mist;
        let text = toml::to_string_pretty(&cfg).expect("serializes");
        assert!(text.contains("theme = \"mist\""), "{text}");
        let back: Config = toml::from_str(&text).expect("parses back");
        assert_eq!(back.appearance.theme, Theme::Mist);
    }

    /// A config from before the clock and number settings reads both as the
    /// language's own, and a chosen pair round-trips in its wire spelling.
    #[test]
    fn the_clock_and_numbers_default_to_the_language() {
        let old: Config =
            toml::from_str("[appearance]\ncolor_blind = \"tritan\"\n").expect("old config loads");
        assert_eq!(old.appearance.clock, ClockFormat::Language);
        assert_eq!(old.appearance.numbers, NumberStyle::Language);
        let mut cfg = Config::default();
        cfg.appearance.clock = ClockFormat::H12;
        cfg.appearance.numbers = NumberStyle::Space;
        let text = toml::to_string_pretty(&cfg).expect("serializes");
        assert!(text.contains("clock = \"h12\"") && text.contains("numbers = \"space\""), "{text}");
        let back: Config = toml::from_str(&text).expect("parses back");
        assert_eq!(back.appearance.clock, ClockFormat::H12);
        assert_eq!(back.appearance.numbers, NumberStyle::Space);
    }

    /// The feed toggle round-trips and can actually be turned off — the
    /// whole point is binding no port at the next start.
    #[test]
    fn the_sfc_feed_can_be_switched_off() {
        let mut cfg = Config::default();
        assert!(cfg.sfc.serve, "the feed listens by default");
        cfg.sfc.serve = false;
        let text = toml::to_string_pretty(&cfg).expect("serializes");
        let back: Config = toml::from_str(&text).expect("parses back");
        assert!(!back.sfc.serve);
    }

    /// The enemy's max-HP clamp carries three distinct answers, and TOML
    /// must keep them apart: a number (this boss caps there), zero (the cap
    /// takes everything) and ABSENT (no override — the UI fills the kind's
    /// default). TOML has no null, so `None` round-trips as an omitted key,
    /// which is exactly the "follow the kind" the UI keys on.
    #[test]
    fn the_max_hp_cap_round_trips_including_its_absence() {
        let mut cfg = Config::default();
        assert!(cfg.enemy.max_hp_cap.is_none(), "no override until one is set");
        let text = toml::to_string_pretty(&cfg).expect("serializes");
        assert!(!text.contains("max_hp_cap"), "an unset override writes no key");
        let back: Config = toml::from_str(&text).expect("parses back");
        assert!(back.enemy.max_hp_cap.is_none());

        for set in [0.05, 0.0] {
            cfg.enemy.max_hp_cap = Some(set);
            let text = toml::to_string_pretty(&cfg).expect("serializes");
            let back: Config = toml::from_str(&text).expect("parses back");
            assert_eq!(back.enemy.max_hp_cap, Some(set), "{set} survives the trip");
        }
    }

    #[test]
    fn the_sfc_setting_round_trips() {
        let mut cfg = Config::default();
        assert!(cfg.sfc.embed, "the creator page is offered out of the box");
        cfg.sfc.embed = false;
        let text = toml::to_string_pretty(&cfg).expect("serializes");
        let back: Config = toml::from_str(&text).expect("parses back");
        assert!(!back.sfc.embed);
    }

    /// The nav's autohide answer. An old config has no `[nav]` at all, and
    /// must land on the standing nav rather than on whatever a derived
    /// default would pick — a nav that vanishes for a user who never asked
    /// for it is a nav they cannot find.
    #[test]
    fn the_nav_stands_still_until_asked_and_round_trips() {
        let cfg = Config::default();
        assert_eq!(cfg.nav.autohide, NavAutohide::Never);

        let old: Config = toml::from_str(
            "[paths]
game_dir = \"\"
",
        )
        .expect("parses");
        assert_eq!(old.nav.autohide, NavAutohide::Never, "a config with no [nav] keeps it");
        assert!(!old.nav.resources, "a config with no [nav] hides the resources");
        let no_field: Config = toml::from_str(
            "[nav]
autohide = \"always\"
",
        )
        .expect("parses");
        assert!(!no_field.nav.resources, "a [nav] from before the switch hides them");
        assert!(no_field.nav.hidden_resources.is_empty(), "and hides none of them");
        let mut cfg = Config::default();
        cfg.nav.hidden_resources = vec!["Gem".into()];
        let back: Config =
            toml::from_str(&toml::to_string_pretty(&cfg).expect("serializes")).expect("parses");
        assert_eq!(back.nav.hidden_resources, vec!["Gem".to_string()]);

        let mut cfg = Config::default();
        cfg.nav.autohide = NavAutohide::Creator;
        let text = toml::to_string_pretty(&cfg).expect("serializes");
        assert!(text.contains("autohide = \"creator\""), "snake_case on the wire: {text}");
        let back: Config = toml::from_str(&text).expect("parses back");
        assert_eq!(back.nav.autohide, NavAutohide::Creator);
    }

    /// The two autostart switches. They decide what the app does BY ITSELF at
    /// start, so their defaults are the whole point: NEITHER fires unasked.
    /// The creator's page is offered (`embed`) but its frame is not built
    /// — offer the page, don't pay for it until asked;
    /// the game is not started either (loud, and it takes the screen). An old
    /// config predating either key must land on those same answers.
    #[test]
    fn neither_autostart_fires_unasked() {
        let cfg = Config::default();
        assert!(!cfg.sfc.autostart, "the creator's frame is not built unasked");
        assert!(!cfg.launch.autostart, "the game is never started unasked");

        // A config written before these keys existed. `#[serde(default)]` has
        // to route each MISSING key through the hand-written Default — which
        // `serve` and `simple` prove here, since `bool`'s zero would read
        // false and the hand-written Default reads true. The two autostarts
        // now happen to agree with `bool`'s zero, so they cannot show it
        // themselves; these two are the probe that the whole section still
        // goes through Default rather than falling back to zeroes.
        let old: Config = toml::from_str(
            "[sfc]
embed = false

[launch]
mode = \"inject\"
",
        )
        .expect("an older config still parses");
        assert!(old.sfc.serve, "a missing key keeps the hand-written default");
        assert!(old.sfc.simple, "a missing key keeps the hand-written default");
        assert!(!old.sfc.autostart, "a missing key keeps the creator's default");
        assert!(!old.launch.autostart);

        let mut cfg = Config::default();
        cfg.sfc.autostart = true;
        cfg.launch.autostart = true;
        let text = toml::to_string_pretty(&cfg).expect("serializes");
        let back: Config = toml::from_str(&text).expect("parses back");
        assert!(back.sfc.autostart);
        assert!(back.launch.autostart);
    }

    /// The shipped default file is what a first run gets; it must parse, and
    /// agree with `Config::default()` (the Settings screen's Reset reads the
    /// latter, so a drift between them is a visible lie).
    #[test]
    fn the_default_file_parses_and_matches_the_defaults() {
        let from_file: Config = toml::from_str(DEFAULT_TOML).expect("default file parses");
        // The ports are the case that actually drifts: `shared/app-consts.json`
        // generates the Rust/TS/C# spellings, but the shipped TOML writes the
        // number a fourth time and no codegen touches it. A first run would
        // then get a config pinning the OLD port while every other layer had
        // moved — so the file is held to the generated constants here.
        assert_eq!(
            from_file.ports.bridge, DEFAULT_BRIDGE_PORT,
            "default-config.toml's [ports] bridge must match shared/app-consts.json"
        );
        assert_eq!(
            from_file.ports.sfc, DEFAULT_SFC_PORT,
            "default-config.toml's [ports] sfc must match shared/app-consts.json"
        );
        // The agent switches, every one of them: each is a door (a socket, a
        // window, a write, the game itself), and a TOML that opened one the
        // defaults keep shut would hand a first run more than Settings ▸
        // Reset would ever restore. `ai_chat` is the live case — it flipped
        // to off in both places at once, and nothing but this
        // would have caught only one of them moving.
        let agent = Config::default().agent;
        assert_eq!(from_file.agent.enabled, agent.enabled);
        assert_eq!(from_file.agent.ai_chat, agent.ai_chat);
        assert_eq!(from_file.agent.allow_write, agent.allow_write);
        assert_eq!(from_file.agent.allow_game, agent.allow_game);
        assert_eq!(from_file.agent.allow_bridge_inspect, agent.allow_bridge_inspect);
        assert!(from_file.agent.token.is_empty(), "the shipped file ships no token");
        assert!(from_file.agent.api_url.is_empty(), "and no API endpoint");
        assert!(from_file.agent.api_key.is_empty(), "and no API key");
        assert!(from_file.agent.api_model.is_empty(), "and names no model");
        assert_eq!(from_file.agent.api_context, agent.api_context);
        assert_eq!(from_file.sfc.embed, Config::default().sfc.embed);
        assert_eq!(from_file.sfc.serve, Config::default().sfc.serve);
        assert_eq!(from_file.sfc.simple, Config::default().sfc.simple);
        assert_eq!(from_file.optimizer.threads, Config::default().optimizer.threads);
        assert_eq!(from_file.optimizer.results_shown, Config::default().optimizer.results_shown);
        assert_eq!(from_file.optimizer.history_runs, Config::default().optimizer.history_runs);
        assert_eq!(
            from_file.optimizer.unnamed_teams_kept,
            Config::default().optimizer.unnamed_teams_kept
        );
        let profile = Config::default().profile;
        assert_eq!(from_file.profile.dir, profile.dir);
        assert_eq!(from_file.profile.auto_backup, profile.auto_backup);
        assert_eq!(from_file.profile.auto_restore, profile.auto_restore);
        assert_eq!(from_file.profile.backup_cooldown_minutes, profile.backup_cooldown_minutes);
        assert_eq!(from_file.profile.keep_fights, profile.keep_fights);
        // The archive caps are the SAME fourth-copy trap as the ports above:
        // `shared/app-consts.json` generates the Rust/TS/C# spellings, and the
        // shipped TOML writes all four numbers again where no codegen reaches
        // them. Held to the generated constants for the same reason.
        assert_eq!(
            from_file.recorder.max_fights, DEFAULT_MAX_FIGHTS,
            "default-config.toml's [recorder] max_fights must match shared/app-consts.json"
        );
        assert_eq!(
            from_file.recorder.max_arena_fights, DEFAULT_MAX_ARENA_FIGHTS,
            "default-config.toml's [recorder] max_arena_fights must match shared/app-consts.json"
        );
        assert_eq!(
            from_file.recorder.max_archive_mb, DEFAULT_MAX_ARCHIVE_MB,
            "default-config.toml's [recorder] max_archive_mb must match shared/app-consts.json"
        );
        assert_eq!(
            from_file.recorder.usage_keep_days, DEFAULT_USAGE_KEEP_DAYS,
            "default-config.toml's [recorder] usage_keep_days must match shared/app-consts.json"
        );
        assert_eq!(
            from_file.recorder.routine_log_keep_days, DEFAULT_ROUTINE_LOG_KEEP_DAYS,
            "default-config.toml's [recorder] routine_log_keep_days must match shared/app-consts.json"
        );
        assert_eq!(
            from_file.recorder.farm_history_keep_days, DEFAULT_FARM_HISTORY_KEEP_DAYS,
            "default-config.toml's [recorder] farm_history_keep_days must match shared/app-consts.json"
        );
        assert_eq!(
            from_file.selection.grace_seconds, DEFAULT_SELECTION_GRACE_SECONDS,
            "default-config.toml's [selection] grace_seconds must match shared/app-consts.json"
        );
        assert_eq!(
            from_file.battles.gap_seconds, DEFAULT_BATTLE_GAP_SECONDS,
            "default-config.toml's [battles] gap_seconds must match shared/app-consts.json"
        );
        let far = BattleSettings { gap_seconds: 10_000 };
        assert_eq!(far.gap(), crate::app_consts::MAX_BATTLE_GAP_SECONDS);
    }

    /// An explicitly configured launcher wins, and a blank one falls back to
    /// the install default — the same empty-means-auto rule the game folder
    /// follows, so the two fields behave alike.
    #[test]
    fn the_launcher_path_is_the_configured_one_or_the_default() {
        let mut cfg = Config::default();
        assert_eq!(
            cfg.effective_launcher_exe(),
            default_launcher_exe(),
            "absent = the install default"
        );

        cfg.paths.launcher_exe = "  D:\\Games\\PlariumPlay\\PlariumPlay.exe  ".to_string();
        assert_eq!(
            cfg.effective_launcher_exe(),
            PathBuf::from("D:\\Games\\PlariumPlay\\PlariumPlay.exe"),
            "a configured path wins, trimmed"
        );

        // Whitespace alone is not a path; it must not defeat the fallback.
        cfg.paths.launcher_exe = "   ".to_string();
        assert_eq!(cfg.effective_launcher_exe(), default_launcher_exe());
    }

    /// The status a settings field renders: a path that is not there is
    /// reported as such, WITH the path it looked at, and `explicit` says
    /// whether the config named it or auto-detection did.
    #[test]
    fn a_missing_path_reports_where_it_looked() {
        let mut cfg = Config::default();
        cfg.paths.game_dir = "Z:\\nope\\build".to_string();
        cfg.paths.launcher_exe = "Z:\\nope\\PlariumPlay.exe".to_string();

        let game = cfg.game_dir_status();
        assert!(!game.ok);
        assert!(game.explicit, "the config named it");
        assert_eq!(game.resolved, "Z:\\nope\\build");
        assert!(game.detail.is_some(), "a failure always says why");

        let launcher = cfg.launcher_exe_status();
        assert!(!launcher.ok);
        assert!(launcher.explicit);
        assert_eq!(launcher.resolved, "Z:\\nope\\PlariumPlay.exe");

        // Blank = auto-detected, whatever this machine happens to have.
        assert!(!Config::default().launcher_exe_status().explicit);
    }

    /// A config written before the launcher became configurable still loads,
    /// and reads as "auto" rather than as an empty path that launches nothing.
    #[test]
    fn the_launcher_path_defaults_when_absent() {
        let old: Config = toml::from_str("[paths]\ngame_dir = \"C:\\\\Games\\\\Raid\"\n")
            .expect("old config loads");
        assert!(old.paths.launcher_exe.is_empty(), "absent = auto");
        assert_eq!(old.effective_launcher_exe(), default_launcher_exe());
    }

    /// A config written before the history cap existed keeps the shipped
    /// thousand — an absent key must not read as "keep nothing".
    #[test]
    fn the_history_cap_defaults_when_absent() {
        let old: Config = toml::from_str("[optimizer]\ntop_n = 10\n").expect("old config loads");
        assert_eq!(old.optimizer.history_runs, 1000);
    }

    /// Same for the unnamed-team cap: a config from before it existed keeps
    /// the shipped ten rather than sweeping every unnamed team on first run.
    #[test]
    fn the_unnamed_team_cap_defaults_when_absent() {
        let old: Config = toml::from_str("[optimizer]\ntop_n = 10\n").expect("old config loads");
        assert_eq!(old.optimizer.unnamed_teams_kept, app_consts::DEFAULT_UNNAMED_TEAMS_KEPT);
    }

    /// A config written before profile sync existed loads, and reads as OFF
    /// — an absent `[profile]` still resolves to the app's own data folder,
    /// which is where this work lived before the setting existed.
    #[test]
    fn an_absent_profile_section_falls_back_to_the_app_data_folder() {
        let app_data = PathBuf::from("C:\\Users\\t\\AppData\\Roaming\\ruestmeister");
        let old: Config = toml::from_str("[optimizer]\ntop_n = 10\n").expect("old config loads");
        assert!(old.profile.dir.is_empty());
        assert!(old.profile.dir_is_default());
        assert_eq!(
            old.profile.effective_dir(Some(&app_data)),
            Some(app_data.clone()),
            "empty is the DEFAULT folder, never 'off' — the work lives somewhere either way"
        );
        // The switches still carry their shipped values, so naming a directory
        // later is the only step needed.
        assert!(old.profile.auto_backup);
        assert_eq!(old.profile.restore_mode(), RestoreMode::Prompt);
        assert!(old.profile.keep_fights, "fights are kept unless switched off");
        assert_eq!(old.stats.spare_soul_days, 90, "a config without the setting reads 90 days");
    }

    /// Whitespace is not a directory: it reads as "not named", so it falls
    /// back to the default rather than sending writes to a path that resolves
    /// to nothing. A named one is trimmed before it is used.
    #[test]
    fn a_blank_profile_dir_is_the_default_and_a_named_one_is_trimmed() {
        let app_data = PathBuf::from("C:\\Users\\t\\AppData\\Roaming\\ruestmeister");
        let mut cfg = Config::default();
        cfg.profile.dir = "   ".into();
        assert!(cfg.profile.dir_is_default());
        assert_eq!(cfg.profile.effective_dir(Some(&app_data)), Some(app_data));

        cfg.profile.dir = "  D:\\OneDrive\\ruestmeister  ".into();
        assert!(!cfg.profile.dir_is_default());
        assert_eq!(
            cfg.profile.effective_dir(None),
            Some(PathBuf::from("D:\\OneDrive\\ruestmeister")),
            "a named folder needs no fallback to resolve"
        );
    }

    /// The three restore answers resolve, and anything else reads as PROMPT.
    /// A hand-edited typo must not silently load another machine's work —
    /// asking is recoverable, loading without asking is not.
    #[test]
    fn an_unknown_restore_mode_falls_back_to_asking() {
        let mode = |s: &str| {
            let mut cfg = Config::default();
            cfg.profile.auto_restore = s.into();
            cfg.profile.restore_mode()
        };
        assert_eq!(mode(RESTORE_SILENT), RestoreMode::Silent);
        assert_eq!(mode(RESTORE_NEVER), RestoreMode::Never);
        assert_eq!(mode(RESTORE_PROMPT), RestoreMode::Prompt);
        assert_eq!(mode("  silent  "), RestoreMode::Silent, "trimmed");
        assert_eq!(mode("Sillent"), RestoreMode::Prompt, "a typo asks");
        assert_eq!(mode(""), RestoreMode::Prompt, "empty asks");
    }

    /// A config written before the CPU setting existed reads as auto, and
    /// auto resolves to every core this machine has but one.
    #[test]
    fn the_cpu_setting_defaults_to_auto_and_resolves_to_all_but_one_core() {
        let old: Config = toml::from_str("[optimizer]\ntop_n = 10\n").expect("old config loads");
        assert_eq!(old.optimizer.threads, 0, "absent = auto");
        assert_eq!(old.optimizer.effective_threads(), auto_cores());
    }

    /// An explicit count is honored, and one larger than the machine (a
    /// config copied from a bigger box) is clamped rather than trusted.
    #[test]
    fn an_explicit_cpu_count_is_clamped_to_the_machine() {
        let mut cfg = Config::default();
        cfg.optimizer.threads = 1;
        assert_eq!(cfg.optimizer.effective_threads(), 1);
        cfg.optimizer.threads = usize::MAX;
        assert_eq!(cfg.optimizer.effective_threads(), available_cores());
    }

    /// The gear family buttons open as a radio pair — one family at a time.
    /// A config written before the setting existed
    /// reads the same way, since the shipped TOML omits `[gear]` entirely and
    /// `serde(default)` fills it from here.
    #[test]
    fn the_gear_families_default_to_one_at_a_time() {
        // The generated const IS the default — one origin for both languages,
        // so a spec that passed here could not pass against a UI fallback
        // that had drifted. Constant on purpose: pinning the generated value
        // is the whole assertion, so clippy's "this is always true" is the
        // property under test, not a mistake.
        #[allow(clippy::assertions_on_constants)]
        {
            assert!(app_consts::DEFAULT_GEAR_FAMILY_EXCLUSIVE);
        }
        assert_eq!(
            Config::default().gear.family_exclusive,
            app_consts::DEFAULT_GEAR_FAMILY_EXCLUSIVE
        );
        let old: Config = toml::from_str(
            "[optimizer]
top_n = 10
",
        )
        .expect("old config loads");
        assert!(old.gear.family_exclusive, "an absent [gear] section takes the default");
        let from_file: Config = toml::from_str(DEFAULT_TOML).expect("default file parses");
        assert!(from_file.gear.family_exclusive, "the shipped file agrees with the default");
    }

    /// The meta day nobody set is the fixed 2026-12-09 (a game update changed
    /// the meta that day), with battles before it at 25% — never today.
    #[test]
    fn an_unset_meta_day_reads_the_fixed_default() {
        let cfg: Config = toml::from_str("[arena]\nfade_days = 7\n").expect("parses");
        assert_eq!(cfg.arena.meta_changed_on, "2026-12-09");
        assert_eq!(cfg.arena.meta_share_pct, 25);
        assert_eq!(Config::default().arena.meta_changed_on, "2026-12-09");
        let set: Config = toml::from_str("[arena]\nmeta_changed_on = \"\"\n").expect("parses");
        assert_eq!(set.arena.meta_changed_on, "", "an emptied day stays empty");
    }

    /// Auto holds a core back, but never all of them: a single-core machine
    /// still runs its search rather than resolving to zero workers.
    #[test]
    fn auto_leaves_one_core_and_never_reaches_zero() {
        let cores = available_cores();
        assert_eq!(auto_cores(), if cores > 1 { cores - 1 } else { 1 });
        assert!(auto_cores() >= 1, "a search always gets at least one worker");
        assert!(auto_cores() <= cores);
    }

    /// Asking for EVERY core is still possible — auto is a default, not a cap.
    #[test]
    fn an_explicit_full_core_count_is_not_held_back() {
        let mut cfg = Config::default();
        cfg.optimizer.threads = available_cores();
        assert_eq!(cfg.optimizer.effective_threads(), available_cores());
    }

    fn scratch(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir()
            .join(format!("ruestmeister-appconfig-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A save that keeps failing (here: a folder stands where the file goes)
    /// is retried, then hands the error back and leaves no staged file.
    #[test]
    fn a_save_that_keeps_failing_gives_up_clean() {
        let dir = scratch("save-fails");
        let target = dir.join("taken");
        std::fs::create_dir_all(&target).unwrap();
        let started = std::time::Instant::now();
        assert!(write_atomic(&target, b"x").is_err());
        assert!(started.elapsed() >= std::time::Duration::from_millis(3000), "it retried");
        let left: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().collect();
        assert_eq!(left.len(), 1, "only the folder: no staged file behind");
    }

    /// A save lands whole through a staged file (none left behind), reads
    /// back as what was saved, and an identical save leaves the file alone.
    #[test]
    fn a_save_is_atomic_and_skips_an_unchanged_file() {
        let dir = scratch("save");
        let path = dir.join("config.toml");
        let mut cfg = Config::default();
        cfg.optimizer.threads = 3;
        cfg.save(&path).unwrap();
        assert_eq!(Config::load(&path).optimizer.threads, 3);
        let only = |d: &Path| std::fs::read_dir(d).unwrap().count();
        assert_eq!(only(&dir), 1, "no staging file left beside it");

        // Same content: not rewritten.
        let before = std::fs::metadata(&path).unwrap().modified().unwrap();
        cfg.save(&path).unwrap();
        assert_eq!(std::fs::metadata(&path).unwrap().modified().unwrap(), before);

        cfg.optimizer.threads = 4;
        cfg.save(&path).unwrap();
        assert_eq!(Config::load(&path).optimizer.threads, 4, "a change is written");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// `[account] sellfile`, read by nothing, leaves the file.
    #[test]
    fn the_unused_account_section_goes() {
        let dir = scratch("account");
        let path = dir.join("config.toml");
        std::fs::write(
            &path,
            "[account]
sellfile = \"x.hsf\"

[optimizer]
threads = 3
",
        )
        .unwrap();
        assert_eq!(Config::load(&path).optimizer.threads, 3);
        assert!(!std::fs::read_to_string(&path).unwrap().contains("[account]"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The saved filters leave the config for the accounts.
    /// A file that held some hands them out and is NOT written back (the
    /// caller places them, then saves); an emptied list is just dropped.
    #[test]
    fn saved_filters_move_out_of_the_config() {
        let dir = scratch("filters");
        let path = dir.join("config.toml");
        let old = "[optimizer]
threads = 3

[[filter_presets]]
id = \"f1\"
name = \"Speed\"
                   catalog = \"gear\"
pinned = true
glyph = \"\"
state = \"{}\"
updated_ms = 1
";
        std::fs::write(&path, old).unwrap();
        let (cfg, moved) = Config::load_moving(&path);
        assert_eq!(cfg.optimizer.threads, 3);
        let list = moved.filter_presets.expect("the filters are handed out");
        assert_eq!(list.as_array().map(Vec::len), Some(1));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), old, "left for the caller to save");

        std::fs::write(
            &path,
            "filter_presets = []
[optimizer]
threads = 3
",
        )
        .unwrap();
        let (_, moved) = Config::load_moving(&path);
        assert!(moved.is_empty());
        assert!(!std::fs::read_to_string(&path).unwrap().contains("filter_presets"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// An unreadable file still yields defaults, but is copied aside first —
    /// the next save writes the defaults over it, and the copy is what keeps
    /// the user's settings recoverable.
    #[test]
    fn a_broken_config_is_kept_aside_before_defaults_take_over() {
        let dir = scratch("broken");
        let path = dir.join("config.toml");
        std::fs::write(&path, "this is [not toml").unwrap();
        let cfg = Config::load(&path);
        assert_eq!(cfg.optimizer.threads, Config::default().optimizer.threads);
        let aside: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().starts_with("config.toml.broken-"))
            .collect();
        assert_eq!(aside.len(), 1, "one copy kept aside");
        assert_eq!(std::fs::read_to_string(aside[0].path()).unwrap(), "this is [not toml");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// The launcher's install folder under LOCALAPPDATA, its executable, the
/// per-app parent it installs games into, and the marker that proves a folder
/// really is a game build. Install-layout facts, not game constants read out of
/// the running game — the SSOT covers the latter. plaCast keeps its own copy
/// (`plaCast/crates/gameart/showcase.json`, `gameart::find_game`) on purpose:
/// each app finds the game by itself, whatever else it does, so do not merge
/// the two.
const LAUNCHER_DIR: &str = "PlariumPlay";
pub const LAUNCHER_EXE: &str = "PlariumPlay.exe";
const STANDALONE_APPS: &str = "StandAloneApps";
/// The file whose presence makes a folder the game "build" dir.
pub const GAME_EXE: &str = "Raid.exe";
/// The launcher's manifest of an installed build, and where in it the build's
/// own id sits: a new id per game patch the launcher installs.
const BUILD_MANIFEST: &str = "manifest.json";
const BUILD_ID_PATH: [&str; 2] = ["options", "buildId"];

/// The installed client's build id, read off the launcher's manifest — what
/// tells one game patch from the next without the game running. None when
/// no build is found or the manifest does not say.
pub fn game_build_id() -> Option<String> {
    let text = std::fs::read_to_string(locate_game_build()?.join(BUILD_MANIFEST)).ok()?;
    let doc: serde_json::Value = serde_json::from_str(&text).ok()?;
    BUILD_ID_PATH.iter().try_fold(&doc, |v, k| v.get(k))?.as_str().map(str::to_string)
}

/// Scans the launcher's per-app folders for a `build` dir containing `Raid.exe`.
/// The folder name has changed across launcher versions, so we scan rather than
/// hardcode it.
/// plaCast's `gameart::find_game` does the same on purpose (see `LAUNCHER_DIR`).
pub fn locate_game_build() -> Option<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").ok()?;
    let apps = Path::new(&local).join(LAUNCHER_DIR).join(STANDALONE_APPS);
    // One unreadable entry must not end the scan — a second install may still
    // be the good one, so skip and keep looking.
    for entry in std::fs::read_dir(apps).ok()?.flatten() {
        let build = entry.path().join("build");
        if build.join(GAME_EXE).exists() {
            return Some(build);
        }
    }
    None
}

/// What one configured path actually resolves to right now, for the settings
/// UI: where it landed, whether that exists, and whether the value came from
/// the file or from the automatic default. The UI renders this verbatim — it
/// never re-derives a path of its own.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PathStatus {
    /// The resolved absolute path, or empty when nothing could be located.
    pub resolved: String,
    /// True when [`Self::resolved`] holds a real game build / launcher.
    pub ok: bool,
    /// True when the config named it; false when this is the auto-default.
    pub explicit: bool,
    /// Why it is not ok. `None` when [`Self::ok`].
    ///
    /// A KEY plus its values, never a finished sentence: this crate cannot
    /// reach the UI's catalog, and a sentence built here would have chosen
    /// the user's language on their behalf.
    pub detail: Option<UiMsg>,
    /// WHERE the app looks when the field is left empty, written with
    /// `%LOCALAPPDATA%` UNEXPANDED.
    ///
    /// Deliberately NOT the resolved path: this is the half a user can paste
    /// into a forum post or a bug report, and the expanded form carries their
    /// Windows account name. The variable form says the same thing, is what
    /// Explorer and every shell accept typed back in, and belongs to nobody.
    pub searched: String,
}

/// The game build's default home, as a user can safely paste it:
/// `%LOCALAPPDATA%\PlariumPlay\StandAloneApps\<app>\build`.
///
/// The middle segment moves between launcher versions, which is exactly why
/// the real lookup SCANS ([`locate_game_build`]) — so the placeholder says
/// `<app>` rather than naming whichever install this machine happens to have.
pub fn searched_game_dir() -> String {
    format!("%LOCALAPPDATA%\\{LAUNCHER_DIR}\\{STANDALONE_APPS}\\<app>\\build")
}

/// The launcher's default home, as a user can safely paste it. One fixed
/// path — unlike the build dir there is nothing to scan for.
pub fn searched_launcher_exe() -> String {
    format!("%LOCALAPPDATA%\\{LAUNCHER_DIR}\\{LAUNCHER_EXE}")
}

impl Config {
    /// How the game folder resolves right now (see [`PathStatus`]).
    pub fn game_dir_status(&self) -> PathStatus {
        let explicit = !self.paths.game_dir.trim().is_empty();
        match self.effective_game_dir() {
            Some(dir) if dir.join(GAME_EXE).is_file() => PathStatus {
                resolved: dir.display().to_string(),
                ok: true,
                explicit,
                detail: None,
                searched: searched_game_dir(),
            },
            Some(dir) => PathStatus {
                resolved: dir.display().to_string(),
                ok: false,
                explicit,
                detail: Some(UiMsg::new(app_messages::PATH_NO_GAME_EXE).with("exe", GAME_EXE)),
                searched: searched_game_dir(),
            },
            None => {
                PathStatus {
                    resolved: String::new(),
                    ok: false,
                    explicit,
                    detail: Some(UiMsg::new(app_messages::PATH_NO_GAME_INSTALL).with(
                        "where",
                        format!("%LOCALAPPDATA%\\{LAUNCHER_DIR}\\{STANDALONE_APPS}"),
                    )),
                    searched: searched_game_dir(),
                }
            }
        }
    }

    /// How the launcher executable resolves right now (see [`PathStatus`]).
    pub fn launcher_exe_status(&self) -> PathStatus {
        let explicit = !self.paths.launcher_exe.trim().is_empty();
        let exe = self.effective_launcher_exe();
        // ONE stat, read once: asking twice can answer differently (a slow
        // share, a file appearing between the calls) and produce a row that is
        // red with no reason shown, or green carrying one.
        let ok = exe.is_file();
        PathStatus {
            ok,
            detail: if ok {
                None
            } else {
                Some(UiMsg::new(app_messages::PATH_NO_LAUNCHER).with("exe", LAUNCHER_EXE))
            },
            resolved: exe.display().to_string(),
            explicit,
            searched: searched_launcher_exe(),
        }
    }
}

/// 64-bit FNV-1a — small, dependency-free, and stable across builds.
///
/// Not a cryptographic hash and does not need to be: it separates inputs that
/// differ. Lives here because both the store's canonical-JSON fingerprint and
/// the bridge's plugin tag need exactly this, and two copies of a hash whose
/// constants must match is the kind of duplication that silently diverges.
pub fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        hash ^= u64::from(*b);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}
