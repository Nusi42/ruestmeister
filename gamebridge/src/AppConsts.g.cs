// AUTO-GENERATED FILE — DO NOT EDIT.
// Source:    shared/app-consts.json
// Generator: scripts/gen-app-events.mjs (npm run gen:events)

namespace Ruestmeister.GameBridge
{
    internal static class AppConsts
    {
        /// <summary>
        /// Default in-game bridge port. Chosen to be unlikely to collide: an
        /// unregistered, sparsely used band, well below Windows' ephemeral range
        /// (49152+) and its reserved exclusions. The app does not depend on
        /// getting it — a taken port is stepped over at launch (`gamelink::ports`)
        /// — but a quiet default means that rarely has to happen. The plugin's own
        /// fallback covers the dev-only doorstop path, which sets no
        /// RUESTMEISTER_BRIDGE_PORT; the UI's copy is only a fallback for an emptied
        /// settings field, since the real value always comes from the config.
        /// </summary>
        public const ushort DEFAULT_BRIDGE_PORT = 42790;

        /// <summary>
        /// The creator's feed. Rüstmeister speaks RSL Helper's protocol, so SFC can
        /// reach it — but on OUR port, not RSL Helper's 8080: both may be running,
        /// and binding 8080 would either fail (the helper got there first) or take
        /// the feed away from it. Same quiet band as the bridge port, and chosen
        /// for the same reason. SFC dials the port from its own RSL Helper
        /// setting and ignores the endpoint URL we hand it, so this number has to
        /// be entered in the creator once. The UI's copy is only a fallback for an
        /// emptied settings field.
        /// </summary>
        public const ushort DEFAULT_SFC_PORT = 42590;

        /// <summary>
        /// The agent endpoint: the MCP server and the OpenAI-compatible door to
        /// the chat window's local model, both on 127.0.0.1 and OFF by default.
        /// Same quiet band as the other two ports, two above the bridge so the
        /// three read as a family in a firewall list. The UI's copy is only a
        /// fallback for an emptied settings field.
        /// </summary>
        public const ushort DEFAULT_AGENT_PORT = 42792;

        /// <summary>
        /// The prefix SellfileCreator gives every key it writes to localStorage —
        /// its account registry, its per-account autosaves, its own settings. NOT
        /// ours to choose: it is SFC's spelling, and the reset in Settings
        /// (`sfc_reset`) matches on it to clear the creator's data and nothing
        /// else. It lives here rather than in the command so an SFC rename lands
        /// in one file, the same reason its icon vocabulary sits in
        /// game-surface.json. Verified against SFC's own `APP_KEY_PREFIX`
        /// (src/lib/accounts.ts).
        /// </summary>
        public const string SFC_STORAGE_PREFIX = "sellfileCreator.";

        /// <summary>
        /// A Battle-screen run's count of battles in a row at every app start —
        /// one, the game's own single press. The Run card keeps what is typed only
        /// while the app is open; 0 means until stopped.
        /// </summary>
        public const uint DEFAULT_RUN_TIMES = 1;

        /// <summary>
        /// A run's default for "stop after this many misses in a row" — one, the
        /// game's own Multi-Battle rule (a miss is a battle whose goal was not met;
        /// with no goal, a loss). Reset with DEFAULT_RUN_TIMES at every start; 0 = never.
        /// </summary>
        public const uint DEFAULT_RUN_STOP_AFTER_MISSES = 1;

        /// <summary>
        /// How many recorded fights the archive keeps on disk before the oldest are
        /// dropped. Deep enough that a skill interaction can be studied across a
        /// dozen real examples from different sessions, while the BYTE budget below
        /// is what actually keeps it honest on a real disk — whichever cap binds
        /// first wins. The UI's copy is only a fallback for an emptied settings
        /// field, since the real value always comes from the config.
        /// </summary>
        public const ulong DEFAULT_MAX_FIGHTS = 1000;

        /// <summary>
        /// How many ARENA battles (Classic, Tag Team, Live Arena, Siege) the
        /// archive keeps, counted apart from DEFAULT_MAX_FIGHTS: an arena evening
        /// is dozens of short battles that would otherwise push every dungeon run
        /// out, and the arena model learns from a long history of its own.
        /// The byte budget still covers both.
        /// </summary>
        public const ulong DEFAULT_MAX_ARENA_FIGHTS = 1000;

        /// <summary>
        /// A soul is probably spare when a copy already wears an equal or higher
        /// soul and no OTHER copy of the champion was in a recorded battle within
        /// this many days. The shipped default of
        /// Settings > Champion stats; the Souls view carries it before the config
        /// lands.
        /// </summary>
        public const uint DEFAULT_SPARE_SOUL_DAYS = 90;

        /// <summary>
        /// How fast an arena battle stops counting: its weight halves every this
        /// many days (0 = never). Three weeks: a meta shift shows within a month,
        /// and a team with a few battles a day still has most of its record
        /// counting. The shipped default of Settings > Arena; scripts/arena-replay.mjs
        /// falls back to it when the config sets none.
        /// </summary>
        public const uint DEFAULT_ARENA_FADE_DAYS = 21;

        /// <summary>
        /// Arena battles older than this many days count nothing (0 = all count).
        /// The shipped default beside DEFAULT_ARENA_FADE_DAYS.
        /// </summary>
        public const uint DEFAULT_ARENA_LEARN_FROM_DAYS = 0;

        /// <summary>
        /// An enemy whose power moved by this many percent or more, either way,
        /// since we met them regeared: an avoided enemy is
        /// tried again at once, and a win against them is not
        /// remembered. Five: the same defence rarely moves
        /// more than a percent or two between meetings, a changed one by far more
        /// (measured on rematches in an arena log). The shipped default of
        /// Settings > Arena; scripts/arena-replay.mjs falls back to it too.
        /// </summary>
        public const uint DEFAULT_ARENA_REGEAR_PCT = 5;

        /// <summary>
        /// The day the arena meta changed (Settings > Arena), YYYY-MM-DD in UTC,
        /// for a config that sets none: a game update
        /// changed the meta that day. A FIXED day: an untouched setting never
        /// moves forward on its own. scripts/arena-replay.mjs falls back to it too.
        /// </summary>
        public const string DEFAULT_ARENA_META_CHANGED_ON = "2026-12-09";

        /// <summary>
        /// The share, in percent, an arena battle fought before the day the meta
        /// changed (Settings > Arena) still counts of what it would. 0: those battles stop counting. Nothing resets: wins
        /// remembered and enemy gear take the same share. 25 is a
        /// guess the replay could not yet test on a log with a meta change in it.
        /// scripts/arena-replay.mjs falls back to it too.
        /// </summary>
        public const uint DEFAULT_ARENA_META_SHARE_PCT = 25;

        /// <summary>
        /// How fast a fight stops counting for the board model (Settings > Battle):
        /// its weight halves every this many days (0 = never). Never: what a
        /// board says about winning moves with the game's rules, not with a meta.
        /// </summary>
        public const uint DEFAULT_BOARD_FADE_DAYS = 0;

        /// <summary>
        /// Fights older than this many days teach the board model nothing
        /// (0 = all count). The shipped default beside DEFAULT_BOARD_FADE_DAYS.
        /// </summary>
        public const uint DEFAULT_BOARD_LEARN_FROM_DAYS = 0;

        /// <summary>
        /// How long a look for damage of the user's own may try moves on one
        /// turn, where its stored column states none (`appconfig::BestSetup`).
        /// </summary>
        public const uint DEFAULT_BEST_BUDGET_MS = 15000;

        /// <summary>
        /// The interface an add-on is built for (`src/moduleKit.ts`, docs/modules.md).
        /// Raised by a change a built add-on would notice.
        /// </summary>
        public const uint MODULE_API = 1;

        /// <summary>
        /// How long Best move may try moves on one PvE turn where it does not aim
        /// for the most damage, in milliseconds (Settings > Best move, 15 s). A look for damage takes its own column's time.
        /// </summary>
        public const uint DEFAULT_PVE_BUDGET_MS = 15000;

        /// <summary>
        /// FROZEN HISTORY: the battle goal's search time, in minutes, that store
        /// migration step 23 wrote into goals saved before it. The
        /// search has no clock now (`AheadSearch.turns`); a migration
        /// step is kept for good, so this value is too. Never read it elsewhere.
        /// </summary>
        public const uint DEFAULT_SEARCH_MINUTES = 15;

        /// <summary>
        /// The shortest time per turn the BEST step may be given, in milliseconds
        /// (3 s to 120 s). A stored time below it is raised
        /// to it when the config is read.
        /// </summary>
        public const uint MIN_BEST_BUDGET_MS = 3000;

        /// <summary>
        /// The longest time per turn the BEST step may be given, in milliseconds.
        /// A place with a turn clock of its own cuts it further, less a margin
        /// (src/bestMove.ts).
        /// </summary>
        public const uint MAX_BEST_BUDGET_MS = 120000;

        /// <summary>
        /// The fight archive's disk budget, in megabytes (10 GB). The count cap
        /// alone does not bound size — one fight is anywhere from a few KB to
        /// megabytes depending on how long it ran — so this is the limit that
        /// actually holds, and the oldest fights are dropped to stay under it. 0
        /// means no byte cap at all. The UI's copy is only a fallback for an emptied
        /// settings field.
        /// </summary>
        public const ulong DEFAULT_MAX_ARCHIVE_MB = 10240;

        /// <summary>
        /// How many days the usage record keeps a piece or champion a sync no
        /// longer finds before it forgets it (about four
        /// weeks, so a bad read cannot wipe history that cannot be rebuilt, while
        /// sold gear does not pile up forever). The UI's copy is only a fallback
        /// for an emptied settings field.
        /// </summary>
        public const uint DEFAULT_USAGE_KEEP_DAYS = 28;

        /// <summary>
        /// How many days the Farm page's History keeps a run (about 60). Older runs are dropped, their gear with them,
        /// when the next run is written; the page hides them at once. The UI's
        /// copy is only a fallback for an emptied settings field.
        /// </summary>
        public const uint DEFAULT_FARM_HISTORY_KEEP_DAYS = 60;

        /// <summary>
        /// How many days the Routine page's log keeps what each step said (about a
        /// year). Older lines are dropped when the log
        /// is next written; the card hides them at once. Arena battles are kept
        /// by the arena log's own cap. The UI's copy is only a fallback for an
        /// emptied settings field.
        /// </summary>
        public const uint DEFAULT_ROUTINE_LOG_KEEP_DAYS = 360;

        /// <summary>
        /// The seconds from one battle's start to the next one's, in every run:
        /// a farm's, a routine's, the Battle page's, retries included. The UI
        /// paints before the config lands, so it carries the same default.
        /// </summary>
        public const uint DEFAULT_BATTLE_GAP_SECONDS = 5;

        /// <summary>
        /// The longest time between battles the Settings field allows, in seconds.
        /// </summary>
        public const uint MAX_BATTLE_GAP_SECONDS = 600;

        /// <summary>
        /// How long a row stays on screen after it is unticked while Selected
        /// only is on, in seconds (0 = it leaves at once, at most 10). Long enough to tick it again after a misclick. The UI
        /// paints before the config lands, so it carries the same default.
        /// </summary>
        public const uint DEFAULT_SELECTION_GRACE_SECONDS = 4;

        /// <summary>
        /// The longest grace time Selected only allows, in seconds. The Settings field and the hook that reads the config
        /// both clamp to it.
        /// </summary>
        public const uint MAX_SELECTION_GRACE_SECONDS = 10;

        /// <summary>
        /// Auto-finish: how many seconds without a better build end an Optimizer
        /// run's full sweep. The UI's copy is the fallback for a cleared Settings
        /// field and for a config that has not loaded.
        /// </summary>
        public const uint DEFAULT_CONVERGE_SECONDS = 30;

        /// <summary>
        /// What a backup file's envelope says it is; a dropped file is told by it.
        /// </summary>
        public const string PROFILE_BUNDLE_KIND = "profile-bundle";

        /// <summary>
        /// What an exported team's envelope says it is. A team file is ONE team:
        /// importing it adds, where a backup restores over the top.
        /// </summary>
        public const string TEAM_FILE_KIND = "team";

        /// <summary>
        /// What an account file's manifest says it is (`accountfile.rs`).
        /// </summary>
        public const string ACCOUNT_FILE_KIND = "account";

        /// <summary>
        /// How many of the best builds an Optimizer run keeps for its results
        /// list (five). The UI's copy is the fallback for a cleared Settings field
        /// and for a config that has not settled.
        /// </summary>
        public const ulong DEFAULT_RESULTS_SHOWN = 5;

        /// <summary>
        /// How many UNNAMED teams — drafts the Optimizer stored in order to run
        /// them — stay around while nothing uses them (ten,
        /// 0 allowed). One that is the Optimizer's subject, sits in the run queue
        /// or is worn by a team is kept whatever its age. The UI's copy is only
        /// a fallback for a config that has not settled, since the real value
        /// always comes from the config.
        /// </summary>
        public const ulong DEFAULT_UNNAMED_TEAMS_KEPT = 10;

        /// <summary>
        /// The shipped "Squishy" target — an endgame arena defender, the fight a
        /// fresh account opens on and the numbers `BUILT_IN_ENEMY_PRESETS["squishy"]`
        /// states in `src/optimizer/model.ts`. It lived in BOTH languages once:
        /// Rust's `EnemyDefaults::default()` carried a hand-copied twin
        /// whose own comment admitted "nothing checks it". One origin now, so re-aiming
        /// the shipped target moves every language at once.
        /// Its maximum HP.
        /// </summary>
        public const double SQUISHY_HP = 140000.0;

        /// <summary>
        /// The shipped "Squishy" target's DEF before anything is done to it.
        /// See `SQUISHY_HP` for why this lives here.
        /// </summary>
        public const double SQUISHY_DEF = 4500.0;

        /// <summary>
        /// What the shipped "Squishy" target hits for.
        /// See `SQUISHY_HP` for why this lives here.
        /// </summary>
        public const double SQUISHY_ATK = 5000.0;

        /// <summary>
        /// The shipped "Squishy" target's own SPEED — the enemy's number, never a
        /// floor for our champion. See `SQUISHY_HP`.
        /// </summary>
        public const double SQUISHY_SPD = 250.0;

        /// <summary>
        /// The shipped "Squishy" target's own RESISTANCE. See `SQUISHY_HP`.
        /// </summary>
        public const double SQUISHY_RES = 600.0;

        /// <summary>
        /// The shipped "Squishy" target's own ACCURACY. See `SQUISHY_HP`.
        /// </summary>
        public const double SQUISHY_ACC = 400.0;

        /// <summary>
        /// The shipped "Squishy" target's level. The level formulas DIVIDE by this,
        /// so it is the one number a card may never carry as 0. See `SQUISHY_HP`.
        /// </summary>
        public const long SQUISHY_LEVEL = 60;

        /// <summary>
        /// The shipped "Squishy" target's Ignore DEF as an attacker, a FRACTION
        /// (0.25 = a Lethal set) — it is what makes our DEF worth less, so it belongs
        /// to the target. See `SQUISHY_HP`.
        /// </summary>
        public const double SQUISHY_IGNORE_DEF = 0.25;

        /// <summary>
        /// Do the gear lists' artifacts / accessories buttons behave as a RADIO
        /// pair (one family at a time) or as two independent toggles? True — one at
        /// a time: the two families are browsed separately
        /// far more often than together, and both on the board at once makes the
        /// longer list the one you scroll past to reach the other.
        /// It lives here because the SCREENS paint before the config has landed and
        /// so cannot wait to be told, which makes the UI's fallback a second copy
        /// of `Gear::default()` — and the last time this default moved, two stale
        /// `?? false`s stayed behind. One origin now.
        /// </summary>
        public const bool DEFAULT_GEAR_FAMILY_EXCLUSIVE = true;

        /// <summary>
        /// Does the sell guard hold pieces that are in a team's saved gear? True:
        /// a sale cannot be undone, and such a piece is
        /// often not worn, so nothing else marks it as wanted. The Gear page asks,
        /// Mirror and a farm run leave the piece alone.
        /// Here because a screen can sell before the config has landed.
        /// </summary>
        public const bool DEFAULT_GEAR_GUARD_TEAM_GEAR = true;

        /// <summary>
        /// Do the gear lists open showing what the sellfile would do with each
        /// piece? True: the Gear screen is where keeping and
        /// selling is decided, so the creator's answer belongs there from the start
        /// — all three verdicts at once (keep, sell, safeguarded), as if the three
        /// toggles had been pressed. It says nothing about the Optimizer's own
        /// screens, which ask a different question about the same pieces.
        /// Here for the same reason as `DEFAULT_GEAR_FAMILY_EXCLUSIVE`: the screen
        /// paints before the config lands, so the UI needs the same fallback the
        /// Rust default uses and the two must not be typed twice.
        /// </summary>
        public const bool DEFAULT_GEAR_SHOW_SFC_VERDICT = true;

        /// <summary>
        /// Why a skill-picker row refuses the pick: the row is a passive, not a cast.
        /// The optimizer crate sends these markers in a profile's `reason`; the UI
        /// matches them and prints its own catalog line (SSOT #3 — a sentence the
        /// user reads comes from the catalog, and the backend has none). They are
        /// cross-language constants, so they live here: a marker respelled on one
        /// side would compile on both and reach the user raw.
        /// </summary>
        public const string NOT_SCOREABLE_PASSIVE = "passive";

        /// <summary>
        /// The row is a cast that deals no damage. See `NOT_SCOREABLE_PASSIVE`.
        /// </summary>
        public const string NOT_SCOREABLE_NO_DAMAGE = "no-damage";

        /// <summary>
        /// Every row of a form with no stat capture (a Mythical synced before she
        /// was ever transformed). See `NOT_SCOREABLE_PASSIVE`.
        /// </summary>
        public const string NOT_SCOREABLE_NO_ALT_CAPTURE = "no-alt-capture";

        /// <summary>
        /// None of the skill's damage can be computed yet (combat::Unscoreable,
        /// mapped in the optimizer crate). See `NOT_SCOREABLE_PASSIVE`.
        /// </summary>
        public const string NOT_SCOREABLE_UNRESOLVED = "unresolved";

        /// <summary>
        /// Its damage would fall as a stat grows. See `NOT_SCOREABLE_UNRESOLVED`.
        /// </summary>
        public const string NOT_SCOREABLE_SINKS = "sinks";

        /// <summary>
        /// Its damage grows with stats in a shape the search can't rank exactly.
        /// See `NOT_SCOREABLE_UNRESOLVED`.
        /// </summary>
        public const string NOT_SCOREABLE_NONLINEAR = "nonlinear";

        /// <summary>
        /// Its damage reads as zero against this enemy. See `NOT_SCOREABLE_UNRESOLVED`.
        /// </summary>
        public const string NOT_SCOREABLE_ZERO = "zero";

        /// <summary>
        /// All its damage is fixed: no gear moves it and it cannot crit, so every
        /// build deals the same. See `NOT_SCOREABLE_UNRESOLVED`.
        /// </summary>
        public const string NOT_SCOREABLE_FIXED = "fixed";

        /// <summary>
        /// The store family holding the account's ROUTINES (the Routine page;
        /// frontend-owned JSON, loaded by `decodeRoutines` in src/routine.ts). The
        /// UI names it on every `store_load_family` / `store_save_family` and the
        /// store refuses any family it does not list, so both sides must spell it
        /// the same: a rename on one side would load nothing and save nowhere.
        /// </summary>
        public const string ROUTINES_FAMILY = "routines";

        /// <summary>
        /// The store family holding the ARENA LOG (every battle an arena leg played,
        /// the avoided enemies, the gems spent; loaded by `decodeArenaLog` in
        /// src/arenaLog.ts). See `ROUTINES_FAMILY` for why it lives here.
        /// </summary>
        public const string ARENA_LOG_FAMILY = "arenaLog";

        /// <summary>
        /// The store family holding each routine leg's LOG (what a key leg said and
        /// played, per leg; loaded by `decodeLegLog` in src/routineRun.tsx), so a
        /// leg's day outlives an app restart. See `ROUTINES_FAMILY` for why it
        /// lives here.
        /// </summary>
        public const string LEG_LOG_FAMILY = "legLog";

        /// <summary>
        /// The store family holding the account's SAVED FILTERS (the collection
        /// screens' saved menu; loaded by `decodeSavedFilters` in
        /// src/filters/savedFilters.ts). Per account: a filter can name the account's
        /// own tags. See `ROUTINES_FAMILY` for why it lives here.
        /// </summary>
        public const string FILTERS_FAMILY = "filterPresets";

        /// <summary>
        /// The store family holding the account's FARMS (the Farm page: the ordered
        /// farm list and the run's own settings; loaded by `decodeFarms` in
        /// src/farm/store.ts). See `ROUTINES_FAMILY` for why it lives here.
        /// </summary>
        public const string FARMS_FAMILY = "farms";

        /// <summary>
        /// The store family holding the account's FOOD SETTINGS (the Farm page's
        /// Food tab, one per account; loaded by `decodeFoodSettings` in
        /// src/farm/store.ts). See `ROUTINES_FAMILY` for why it lives here.
        /// </summary>
        public const string FOOD_SETTINGS_FAMILY = "foodSettings";

        /// <summary>
        /// The store family holding the account's FARM RUNS (the Farm page's
        /// Runs tab: one record per run; loaded by `decodeFarmRuns` in
        /// src/farm/store.ts). See `ROUTINES_FAMILY` for why it lives here.
        /// </summary>
        public const string FARM_RUNS_FAMILY = "farmRuns";

        /// <summary>
        /// The store family holding the GEAR each farm run brought in (the Farm
        /// page's History; loaded by `decodeFarmGear` in src/farm/gearLog.ts).
        /// Apart from `FARM_RUNS_FAMILY`: a run can hold thousands of pieces, and
        /// the runs are read without them.
        /// </summary>
        public const string FARM_GEAR_FAMILY = "farmGear";

        /// <summary>
        /// The store family holding the account's CONDITION TEMPLATES (lines and
        /// groups kept under a name, copied into any team's battle plan or goal;
        /// loaded by `decodeCondTemplates` in src/condTemplates.ts). Per account: a
        /// template can name the account's own champions. See `ROUTINES_FAMILY` for
        /// why it lives here.
        /// </summary>
        public const string CONDITION_TEMPLATES_FAMILY = "condTemplates";

        /// <summary>
        /// The store family holding the account's COPY NUMBERS (which of several
        /// copies of one champion is "Kael II"; loaded by `decodeCopyNumbers` in
        /// src/copyNumberStore.ts). See `ROUTINES_FAMILY` for why it lives here.
        /// </summary>
        public const string COPY_NUMBERS_FAMILY = "copyNumbers";

        /// <summary>
        /// The store family holding the vault as the game reports it. SYNCED, not
        /// authored: it never travels in a bundle, and the far machine re-reads it.
        /// Here because the scripts that read `index.db` name it too
        /// (scripts/sfc-verdict-check.mjs).
        /// </summary>
        public const string VAULT_FAMILY = "artifacts";

        /// <summary>
        /// The store family holding the roster as the game reports it. Synced, like
        /// `VAULT_FAMILY`, and here for the same reason.
        /// </summary>
        public const string ROSTER_FAMILY = "champions";

        /// <summary>
        /// The store family holding the account's retained SFC sellfile
        /// (src-tauri/src/sellfile_shelf.rs), as sfclink keeps it. AUTHORED: SFC
        /// hands it over once and cannot be asked again, so it travels in the
        /// bundle. Here for the same reason as `VAULT_FAMILY`.
        /// </summary>
        public const string SELLFILE_FAMILY = "sellfile";

        /// <summary>
        /// The tie-tolerance ceiling, in PERCENT of the best score (0..20%).
        /// Spelled once because the slider's max, the
        /// stored-settings clamp (`normalizeTieTolerance`, model.ts) and the
        /// solver-side clamps (pool.rs after /100, lib.rs defensively on raw
        /// `Settings`) must agree — before this entry the last of those said
        /// 50%, so a run entered around the UI (frozen case files, store_run)
        /// quietly accepted a tolerance no shipped door allows.
        /// </summary>
        public const double TIE_TOLERANCE_MAX_PCT = 20.0;

        /// <summary>
        /// The bridge's `vaultFull` value when an equip would overflow the
        /// artifact storage (ArtifactEquipper.cs writes it, gamelink reads it and
        /// the app words it as EQUIP_NO_ROOM_ARTIFACTS). Spelled once: a rename on
        /// one side alone would word every refusal as the other pool.
        /// </summary>
        public const string VAULT_POOL_GEAR = "gear";

        /// <summary>
        /// As VAULT_POOL_GEAR, for the rings/amulets/banners storage.
        /// </summary>
        public const string VAULT_POOL_ACCESSORY = "accessory";

        /// <summary>
        /// The bridge's word for a piece the account no longer has (sold, used
        /// as food): ArtifactEquipper.cs's error on one slot of an equip plan,
        /// ArtifactSeller.cs's skip reason. A routine's equip reads it as no
        /// failure: the champion wears the rest and fights.
        /// </summary>
        public const string PIECE_GONE = "not_found";

        /// <summary>
        /// The secret every request to the game connection carries, in
        /// %LOCALAPPDATA%/ruestmeister: made once by the app (crates/gamelink/src/key.rs),
        /// read by the plugin (BridgeKey.cs) and the scripts. A web page can reach the
        /// port, but not this file.
        /// </summary>
        public const string BRIDGE_KEY_FILE = "bridge.key";

        /// <summary>
        /// The request header that carries the key in BRIDGE_KEY_FILE.
        /// </summary>
        public const string BRIDGE_KEY_HEADER = "X-Ruestmeister-Key";

        /// <summary>
        /// The stamp the app writes next to the plugin it deploys into the bridge
        /// bundle (`autopilot::bridge_stamp`): which build is installed, read without
        /// opening the multi-megabyte DLL. The dev scripts that copy a fresh plugin
        /// in (bridge-inject.ps1, dev-bridge.ps1) delete it by this name, so the
        /// app hashes what is really installed; a rename on one side alone would
        /// leave a stamp vouching for a plugin that is gone.
        /// </summary>
        public const string BRIDGE_STAMP_FILE = "ruestmeister-bridge.json";

        /// <summary>
        /// What the app was called: its old identifier, product name and folder
        /// name, all one word. Only the take-over of its data reads it
        /// (`takeover.rs`, `takeOver.tsx`).
        /// </summary>
        public const string OLD_APP_NAME = "rslpLAy";

        /// <summary>
        /// The icon KINDS: the app asks the backend for `kind:id`, the backend
        /// caches by kind and passes it to the bridge, whose GameAssets picks
        /// each kind's home bundle by it. A kind renamed on one side alone
        /// fetches nothing and says nothing, so each is spelled here once; the
        /// UI's `IconKind` type is the union of these, so a literal kind at a
        /// call site is checked against this file.
        ///
        /// A champion's portrait, by type id.
        /// </summary>
        public const string ICON_KIND_HERO = "hero";

        /// <summary>
        /// A skill's icon, by skill type id.
        /// </summary>
        public const string ICON_KIND_SKILL = "skill";

        /// <summary>
        /// A status effect's icon, by its sprite name.
        /// </summary>
        public const string ICON_KIND_EFFECT = "effect";

        /// <summary>
        /// A small map or board marker, by its sprite name.
        /// </summary>
        public const string ICON_KIND_MARKER = "marker";

        /// <summary>
        /// A gear piece's sprite, by its sprite name.
        /// </summary>
        public const string ICON_KIND_ARTIFACT = "artifact";

        /// <summary>
        /// A resource's icon (silver, gems, keys), by its name.
        /// </summary>
        public const string ICON_KIND_RESOURCE = "resource";

        /// <summary>
        /// A shard's icon; shipped only, never asked of the game.
        /// </summary>
        public const string ICON_KIND_SHARD = "shard";

        /// <summary>
        /// An item's icon; shipped only, never asked of the game.
        /// </summary>
        public const string ICON_KIND_ITEM = "item";

        /// <summary>
        /// An area's key art: never shipped, asked of the game and kept per game version.
        /// </summary>
        public const string ICON_KIND_ART = "art";

        /// <summary>
        /// The address scheme of a picture out of the installed game (`pictures.rs`).
        /// </summary>
        public const string GAME_ART_SCHEME = "gameart";

        /// <summary>
        /// The most lines one bridge `/batch` may carry: the plugin refuses a
        /// longer one, and the battle shadow's tries split their requests under
        /// it (`battle_shadow::try_many`). A repeated block's lines count once each.
        /// </summary>
        public const int BRIDGE_MAX_BATCH_OPS = 256;

        /// <summary>
        /// The walker root of a hooked call's argument, spelled
        /// `<prefix>SEQ:N` (the plugin's `CallEvents`, the Summons watch in
        /// `summons.rs`): the plugin resolves it, the app builds it. A rename on
        /// one side alone would leave every summon record unreadable.
        /// </summary>
        public const string CALL_EVENT_ROOT_PREFIX = "@call-event:";

        /// <summary>
        /// The main window's label: Tauri's own for the first window, which no
        /// code of ours gives. What the app does once is this window's
        /// (`isMainWindow`).
        /// </summary>
        public const string MAIN_WINDOW = "main";

        /// <summary>
        /// The chat window's label: Rust opens it under this name, and the bundle
        /// tells which app it is by it (or by `?window=` in a browser).
        /// </summary>
        public const string CHAT_WINDOW = "chat";

        /// <summary>
        /// The search-tree window's label: Rust opens it under this name, and the
        /// bundle tells which app it is by it (or by `?window=` in a browser).
        /// </summary>
        public const string SEARCH_TREE_WINDOW = "searchTree";

        /// <summary>
        /// What the label of an account's own window starts with; a number
        /// follows. It holds the whole app, as the main window does.
        /// </summary>
        public const string ACCOUNT_WINDOW = "account";

        /// <summary>
        /// The pace graph's own window (the Turns card's graph, made large): Rust
        /// opens it under this name, and the bundle tells which app it is by it
        /// (or by `?window=` in a browser).
        /// </summary>
        public const string PACE_WINDOW = "pace";

        /// <summary>
        /// In a second window's address: which app it is, by its label. Rust
        /// writes the address, the page reads it, as with the three below.
        /// </summary>
        public const string WINDOW_PARAM = "window";

        /// <summary>
        /// In an account window's address: the account it was opened for.
        /// </summary>
        public const string ACCOUNT_PARAM = "account";

        /// <summary>
        /// In the pace window's address: the label of the window it was opened from.
        /// </summary>
        public const string PACE_OF_PARAM = "of";

        /// <summary>
        /// In the search-tree window's address: the fight it opens on.
        /// </summary>
        public const string FIGHT_PARAM = "fight";
    }
}
