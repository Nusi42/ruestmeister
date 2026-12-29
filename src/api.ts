// Typed wrappers around every Tauri command + the backend types they carry.
// Field names mirror the Rust serde output (snake_case) — the Rust side is
// the source of truth: src-tauri/src/lib.rs and src-tauri/src/runner.rs.

import { convertFileSrc, invoke as tauriInvoke } from "@tauri-apps/api/core";
import type { EventCallback, UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { ClanBossKey } from "./gameSurface";
import type { SavedTeamLeg } from "./keyLegs";
import type { DraftAct, LiveLine } from "./plans";
import type { UiMsg } from "./appMessages";
import type { GameNamesData, GameNamesStatus } from "./gameNames";
import type { Board, BoardObservation } from "./boardModel";
import type { FamilyPatch } from "./familyPatch";
import type { MoveOutcome } from "./bestMove";
import type {
  ARENA_LOG_FAMILY,
  CONDITION_TEMPLATES_FAMILY,
  COPY_NUMBERS_FAMILY,
  FARMS_FAMILY,
  FARM_GEAR_FAMILY,
  FARM_RUNS_FAMILY,
  FILTERS_FAMILY,
  FOOD_SETTINGS_FAMILY,
  LEG_LOG_FAMILY,
  ROUTINES_FAMILY,
} from "./appConsts";

/** A backend call slower than this is said at debug level (dev builds):
 *  the devtools console shows it, the log file keeps Info and up. Most were
 *  game calls waiting on the game's frame; the log drowned in them. */
const SLOW_CALL_MS = 500;
async function timedInvoke<T>(...a: Parameters<typeof tauriInvoke>): Promise<T> {
  const from = performance.now();
  try {
    return await tauriInvoke<T>(...a);
  } finally {
    const ms = performance.now() - from;
    if (ms > SLOW_CALL_MS) console.debug(`[slow call] ${a[0]}: ${Math.round(ms)} ms`);
  }
}
// `?.`: the e2e specs import this module under Node, which has no `env`.
const plainInvoke: typeof tauriInvoke = import.meta.env?.DEV ? timedInvoke : tauriInvoke;

/** The calls that change the account in the game piece by piece. */
const GAME_CHANGES = new Set([
  "champion_ascend",
  "champion_brew",
  "champion_feed",
  "champion_rank_up",
  "execute_equip",
  "execute_equip_batch",
  "execute_sell",
  "relic_level_up",
  "relic_rank_up",
  "sell_stage",
  "set_hero_locks",
  "upgrade_piece",
  // The stored data on the move: an app closed under one of these leaves it
  // half done.
  "profile_backup",
  "profile_drop_fights",
  "profile_move_folder",
  "profile_restore",
  "take_over_start",
]);
/** A change of the account is several calls with a breath between them. */
const CHANGE_REST_MS = 5_000;
let changing = 0;
let changedMs = -Infinity;
/** Whether the app is changing the account in the game now, or did a moment
 *  ago: nothing may close the app in between. */
export const changesGame = (): boolean =>
  changing > 0 || performance.now() - changedMs < CHANGE_REST_MS;

const invoke: typeof tauriInvoke = (cmd, ...rest) => {
  if (!GAME_CHANGES.has(cmd)) return plainInvoke(cmd, ...rest);
  changing += 1;
  return plainInvoke<never>(cmd, ...rest).finally(() => {
    changing -= 1;
    changedMs = performance.now();
  });
};

/** Hears an event about the game THIS window shows (Rust `games::tell`). A
 *  plain `listen` hears what is sent to every other window too, so it would
 *  take another account's news for its own. */
export const listenHere = <T>(event: string, onEvent: EventCallback<T>): Promise<UnlistenFn> =>
  getCurrentWebviewWindow().listen<T>(event, onEvent);

// Event names are cross-language constants: the same string has to be spelled
// identically here and in Rust, and no compiler checks that. They are
// generated into ./appEvents from shared/app-events.json (see
// scripts/gen-app-events.mjs) and re-exported here so call sites keep one
// import for the whole backend surface. The shipped port defaults are the
// same kind of constant (shared/app-consts.json → ./appConsts).
export * from "./appEvents";
export * from "./appConsts";
// Backend messages: `UiMsg` and `uiMsg()`, re-exported so a call site keeps
// one import for everything that crosses the wire.
export * from "./appMessages";

// ------------------------------- bridge / app -------------------------------

export type BridgeHealth =
  | { state: "offline"; detail: UiMsg }
  | { state: "online"; logged_in: boolean; scene: string; port: number | null };

/** How the installed bridge compared to the one this build carries
 *  (mirrors `autopilot::bridge_stamp::BridgeState`). */
export type BridgeState = "missing" | "current" | "outdated" | "newer";

/** Result of the startup bridge check (mirrors Rust `BridgeCheck`). The app
 *  installs or updates the bridge on its own; `note` is the one line worth
 *  telling the user, and is null when nothing needed doing. `deferred` means
 *  an update is ready but was left uninstalled because it would have to stop
 *  the running game — the UI asks, and calls `bridgeInstall` on a yes. */
export type BridgeCheck = { state: BridgeState; note: UiMsg | null; deferred: boolean };

/** Mirrors `appconfig::PathStatus` — where one configured install path lands
 *  right now. `resolved` is what the app WILL use (auto-detected when the
 *  field is empty), `explicit` says the config named it, and `detail` is the
 *  ready-to-show reason when `ok` is false. */
export type PathStatus = {
  resolved: string;
  ok: boolean;
  explicit: boolean;
  /** Why it is not ok — a backend message (key + values), null when ok.
   *  Render it with `uiMsg(t, …)`, never as text. */
  detail: UiMsg | null;
  /** Where the app LOOKS when the field is left empty, with `%LOCALAPPDATA%`
   *  left unexpanded — the shareable half of the readout. Never derived here:
   *  Rust owns both this and `resolved`, so the row cannot state a second
   *  opinion about where the app searches. */
  searched: string;
};

/** Both install paths, resolved together (Rust `PathReport`). */
export type PathReport = { game_dir: PathStatus; launcher_exe: PathStatus };

/** How long a Settings edit rests before it is written. Long enough that
 *  typing a path is one save rather than one per keystroke, short enough that
 *  leaving the page right after a change practically never races the flush.
 *  Lives here (not in the page) so a spec that waits it out imports the
 *  number instead of guessing past it. */
export const SETTINGS_AUTOSAVE_MS = 600;
/** How long a burst of Gear-screen clicks may go on before Mirror asks the
 *  game to follow (a tick sync, or a piece to show). Here for the same
 *  reason as `SETTINGS_AUTOSAVE_MS`: a spec that waits it out imports it. */
export const MIRROR_DEBOUNCE_MS = 400;
/** How often Mirror reads the game while the gear panel is open there: its
 *  sell mode, and the piece tapped open. A tap wants to land at reaction
 *  speed, and the read is ONE batched request. */
export const MIRROR_POLL_MS = 500;

/** How the bridge came up (mirrors `autopilot::launcher::LaunchOutcome`). */
export type LaunchOutcome =
  | { outcome: "already_running" }
  | { outcome: "started"; seconds: number }
  | { outcome: "attached"; seconds: number };

export type AccountView = {
  level: number;
  total_power: number;
  has_alliance: boolean;
  /** Display name (the game shows "ID#<id>" when unset). */
  name: string | null;
  /** The um/im-style Plarium social id. */
  social_id: string | null;
  /** Clan tag — null until the game has shown the clan screen this session. */
  alliance_tag: string | null;
};

export type TaskStatus = "dispatched" | "skipped" | "failed";
export type TaskReport = { task: string; status: TaskStatus; detail: string | null };

export type TruthCheck = {
  used_for: string;
  target: string;
  holds: boolean;
  detail: string;
};

export type ResourceMap = Record<string, number>;

/** A champion's mastery scrolls by kind, held and spent together. `full`:
 *  every scroll there is, so no Minotaur win gives them more. */
export type HeroScrolls = { id: number; got: Record<string, number>; full: boolean };

/** Home's board: who the account is and what it holds, as read at `read_ms`.
 *  `resources` is keyed by the GAME'S resource ids (the keys its picture and
 *  name lookups take, resource-icons.json); `shards` by shard kind — shards
 *  are not resources to the game. */
export type AccountBoard = {
  account: AccountView;
  resources: ResourceMap;
  shards: ResourceMap;
  read_ms: number;
};

/** One of the game's drop rules for one rarity of one shard kind
 *  (`summons.rs`). `chance` and `step` are fractions (0.005 = 0.5%); `from`
 *  is how many summons without the rarity pass before `step` starts adding. */
export type DropRule = {
  rarity: string;
  chance: number;
  step?: number | null;
  from?: number | null;
};

/** A shard kind's drop rules, lowest rarity first. `gameCounts`: the game
 *  holds this kind's Mercy counts (Cursed Remnants) — the app reads them,
 *  they are never set by hand. `price`: what one summon costs now, in what
 *  the account holds of the kind (1 for a shard); null for rules the last
 *  read did not answer — the kind cannot be summoned now. */
export type ShardRules = {
  kind: string;
  rules: DropRule[];
  gameCounts: boolean;
  price: number | null;
};

/** A server event that gives one shard kind its own drop rules for a while
 *  (a 2x summon event). */
export type ShardEvent = {
  kind: string;
  name: string;
  fromMs: number;
  toMs: number;
  rules: DropRule[];
};

/** One champion the app saw come from a shard. `unsure`: two kinds fell in
 *  one read, so which kind gave them is the app's best guess. Mirrors
 *  `summons.rs` `Summon`. */
export type Summon = {
  atMs: number;
  kind: string;
  heroId: number;
  typeId: number;
  rarity: string;
  unsure: boolean;
  /** The summons it took, itself included, since the last champion of its
   *  rarity from its kind; absent where the rarity is not counted, or the
   *  summon was recorded before the app kept it. */
  took?: number;
};

/** The Summons page's document for one account (`summons.rs`). */
export type SummonsDoc = {
  /** Summons since the last champion of that rarity, by kind then rarity. */
  counts: Record<string, Record<string, number>>;
  /** When a kind's counts were last set by hand. */
  setMs: Record<string, number>;
  /** The summons the app saw, newest first. */
  history: Summon[];
  /** Every summon the app saw, per kind. */
  seen: Record<string, number>;
  /** Of those, how many gave each rarity, by kind then rarity. */
  hits: Record<string, Record<string, number>>;
  rules: ShardRules[];
  rulesMs: number | null;
  events: ShardEvent[];
};

/** One relic the account holds (`typeId` joins relics.json `relics`). */
export type OwnedRelic = {
  id: number;
  typeId: number;
  rank: number;
  level: number;
  /** Worn by a champion. */
  equipped: boolean;
  /** Its gem slots: the shape a gem must have, and the gem in it. */
  sockets: { shape: string; stoneId: number | null }[];
};

/** One gem the account holds (`typeId` joins relics.json `stones`). */
export type OwnedStone = { id: number; typeId: number; equipped: boolean };

export type RelicInventory = {
  relics: OwnedRelic[];
  stones: OwnedStone[];
  /** Basalt per rank: `basalt[r - 1]` is rank r's. */
  basalt: number[];
  starstones: number;
};

/** What a level up or rank up did, read back off the account. */
export type RelicChange = { before: OwnedRelic; after: OwnedRelic; starstonesSpent: number };

/** The game's relic storage has a relics tab and a gems tab. */
export type RelicStorageKind = "relics" | "stones";
/** What the game's sell panel holds ticked, and on which tab — a relic id
 *  and a gemstone id may be the same number. */
export type TickedNow = { kind: RelicStorageKind; ids: number[] };

/** One kind of soul the account holds — mirrors gamelink::Soul. `id` is the
 *  game's soul type id (what the Soul Collection's slots carry), `rarity`
 *  the game's HeroRarity number, `baseTypeId` the champion's base type. */
export type SoulRow = {
  id: number;
  grade: number;
  rarity: number;
  baseTypeId: number;
  count: number;
};

/** How one champion list draws a champion — mirrors appconfig::ChampView.
 *
 *  The three champion surfaces (the Champions screen, a picker, the Teams
 *  screen) render the same rows through the same component, so what differs
 *  between them is this one value, never a renderer of their own. */
export type ChampView = "grid" | "table" | "card";

/** Every champion view, in the order the view buttons show them. */
export const CHAMP_VIEWS: readonly ChampView[] = ["grid", "table", "card"];

/** The three champion SURFACES. Each opens with its own configured view and
 *  keeps its own retained filter/view state; they are otherwise one component
 *  drawing one kind of thing. */
export type ChampSurface = "champions" | "picker" | "teams";

/** Every surface, in the order Settings shows a row for each. */
export const CHAMP_SURFACES: readonly ChampSurface[] = ["champions", "picker", "teams"];

/** Which `roster` key holds a surface's configured view — the ONE mapping
 *  from a surface to its setting, so no call site ever spells a config key.
 *  It lives here, beside the config shape itself, because all three readers
 *  need it and none of them should have to import a screen to get it: the
 *  champ table (every list's own view), the Teams screen (its member list)
 *  and Settings (a row per surface). */
export const CHAMP_VIEW_KEY = {
  champions: "view_champions",
  picker: "view_picker",
  teams: "view_teams",
} as const satisfies Record<ChampSurface, "view_champions" | "view_picker" | "view_teams">;

/** When the left nav gets out of the way — mirrors `appconfig::NavAutohide`.
 *
 *  Hidden it is not gone: the app name in the top-left corner is its hover
 *  target, and it flies back OVER the page rather than pushing it, so nothing
 *  underneath reflows on the way in. "creator" is the page that earns it
 *  first — a whole second app in a frame, wanting every pixel of width. */
export type NavAutohide = "never" | "creator" | "always";
/** The app's look — mirrors Rust `appconfig::Theme`. `navy` is the look the
 *  app has always had; the table of what each one is lives in theme.ts. */
export type Theme = "navy" | "dusk" | "parchment" | "mist";
/** Every theme, in the order Settings offers them, and their catalog keys. */
export const THEMES_IN_ORDER: readonly Theme[] = ["navy", "dusk", "parchment", "mist"];
export const THEME_KEYS = {
  navy: "settings.themeNavy",
  dusk: "settings.themeDusk",
  parchment: "settings.themeParchment",
  mist: "settings.themeMist",
} as const satisfies Record<Theme, string>;
/** Mirrors Rust `appconfig::ColorBlind`. */
export type ColorBlind = "normal" | "okabeIto" | "tritan";

/** Every answer, in the order Settings offers them. */
export const NAV_AUTOHIDE: readonly NavAutohide[] = ["never", "creator", "always"];

/** What the user reads for each answer, as catalog KEYS — beside the values
 *  rather than in the card, so a fourth answer cannot arrive without its
 *  label, and keys rather than English since this file has no `t`. */
export const NAV_AUTOHIDE_KEYS = {
  never: "settings.navAutohideNever",
  creator: "settings.navAutohideCreator",
  always: "settings.navAutohideAlways",
} as const satisfies Record<NavAutohide, string>;

/** The colour-blind palettes, in the order Settings offers them, and their
 *  catalog keys — beside the values, as `NAV_AUTOHIDE`'s are. */
export const COLOR_BLIND_MODES: readonly ColorBlind[] = ["normal", "okabeIto", "tritan"];
export const COLOR_BLIND_KEYS = {
  normal: "settings.colorBlindNormal",
  okabeIto: "settings.colorBlindRedGreen",
  tritan: "settings.colorBlindBlueYellow",
} as const satisfies Record<ColorBlind, string>;

/** The clock times and dates are written in — mirrors Rust
 *  `appconfig::ClockFormat`. "language": the language's own. */
export type ClockFormat = "language" | "h12" | "h24";
/** The separators numbers are written with — mirrors Rust
 *  `appconfig::NumberStyle`, named by the thousands separator: comma
 *  "1,234.5", dot "1.234,5", space "1 234,5". "language": the language's own. */
export type NumberStyle = "language" | "comma" | "dot" | "space";

/** Every answer, in the order Settings offers them, and their catalog keys. */
export const CLOCK_FORMATS: readonly ClockFormat[] = ["language", "h12", "h24"];
export const CLOCK_FORMAT_KEYS = {
  language: "settings.formatAsLanguage",
  h12: "settings.clock12",
  h24: "settings.clock24",
} as const satisfies Record<ClockFormat, string>;
export const NUMBER_STYLES: readonly NumberStyle[] = ["language", "comma", "dot", "space"];

/** Mirrors appconfig::Config — the full file, so saving round-trips every key. */
export type AppConfig = {
  paths: { game_dir: string; launcher_exe: string; bundle_dir: string };
  /** How the bridge is loaded, and whether the app brings the game up by
   *  itself when no bridge answers at start (attaching to a running game in
   *  preference to restarting it). */
  launch: { mode: "inject" | "doorstop"; autostart: boolean };
  ports: { bridge: number; sfc: number; agent: number };
  /** `max_archive_mb` is the archive's disk budget; whichever cap binds
   *  first wins, and 0 means count-only. */
  recorder: {
    max_fights: number;
    max_arena_fights: number;
    max_archive_mb: number;
    /** Days the usage record keeps a piece or champion a sync no longer
     *  finds. */
    usage_keep_days: number;
    /** Days the Routine page's log keeps what each step said. */
    routine_log_keep_days: number;
    /** Days the Farm page's History keeps a run. */
    farm_history_keep_days: number;
  };
  /** Lists with a selection: how long an unticked row stays while Selected
   *  only is on (seconds, 0 = at once). */
  selection: { grace_seconds: number };
  /** The Farm page's runs: seconds from one battle's end to the next's start. */
  battles: { gap_seconds: number };
  /** App-wide optimizer search behavior (Settings screen) — how many builds a run keeps, how it ends, and how many
   *  cores it may use (`threads: 0` = auto, every core). */
  optimizer: {
    results_shown: number;
    auto_finish: boolean;
    converge_seconds: number;
    threads: number;
    /** How many past runs the optimizer's history keeps per account. The
     *  store applies it only when a run is added or the list is read — never
     *  as this number is typed (Settings autosaves per keystroke). */
    history_runs: number;
    /** How many UNNAMED teams (drafts the Optimizer stored to run) are kept
     *  when nothing uses them — the subject, the queue and teams always
     *  keep theirs. Applied when the Optimizer stores a new one; 0 = none. */
    unnamed_teams_kept: number;
  };
  /** How the arena legs learn their chances (Settings › Arena): a battle's
   *  weight halves every `fade_days` (0 = never), and battles older than
   *  `learn_from_days` count nothing (0 = all). `learn_from_days` also
   *  bounds what a Live Arena enemy's card reads. A battle before
   *  `meta_changed_on` (`YYYY-MM-DD`, UTC; empty = none) counts
   *  `meta_share_pct` percent of what it would. `count_test_battles`: Siege
   *  test battles teach the chances (each account's log takes it on at its
   *  next read, `readHandFights`). */
  arena: {
    fade_days: number;
    learn_from_days: number;
    regear_pct: number;
    meta_changed_on: string;
    meta_share_pct: number;
    count_test_battles: boolean;
  };
  /** How the board model learns and how long the BEST step may try moves
   *  (Settings › Battle): fade and cut-off as the arena's; `weights` set by
   *  hand under kind and feature (`overrideKey`, `src/boardModel.ts`), standing in for the
   *  learned ones; the Best move setups (`src/bestSetups.ts`). */
  battle_model: {
    fade_days: number;
    learn_from_days: number;
    weights: Record<string, number>;
    /** The time per turn of every aim but damage (a look for damage takes
     *  its setup's). */
    pve_budget_ms: number;
    /** The setups the user made (`appconfig::BestSetup`); the shipped ones
     *  live in `src/bestSetups.ts`. */
    setups: BestSetup[];
    /** The setup Best move plays by, app-wide ("" or gone: the shipped
     *  default). */
    setup: string;
    /** Setups kept out of the brain button's menu, by id. */
    hidden_setups: string[];
    /** Best move's search trees kept with each fight (`appconfig::BestTrees`):
     *  `record` keeps each live turn's search as it ran; `deeper` runs a
     *  damage search again without the time per turn, a level deeper. */
    trees: { record: boolean; deeper: boolean };
  };
  /** How champion stats read app-wide (Settings).
   *  `assumed_ignore_def` is the attacker's Ignore DEF that eHP is shown
   *  against OUTSIDE the optimizer — eHP is only defined against an attacker,
   *  and a stat table has no Scenario to ask. The optimizer ignores this and
   *  keeps reading its own Enemy card. */
  stats: {
    assumed_ignore_def: number;
    /** How often the quoted ACCURACY should land a debuff, as a fraction. */
    debuff_land_chance: number;
    /** How often the quoted RESISTANCE should resist one. Lower than the
     *  landing figure by default: the curve is not symmetric, so 95% resisting
     *  costs ~148 resistance where 95% landing costs ~14 accuracy. Both are
     *  held to the band the curve can reach (`DEBUFF_CHANCE_BAND`) wherever
     *  they are read — nothing beats the cap. */
    debuff_resist_chance: number;
    /** Days back another copy's last battle keeps a soul from being called
     *  spare in the Souls view. */
    spare_soul_days: number;
  };
  /** What the optimizer's Enemy card STARTS at for a champion with no
   *  scenario yet. Never rewrites a scenario the user has already edited. */
  enemy: {
    /** Which NAMED enemy the defaults are aimed at — its id ("sturdy"), or
     *  "" for None / hand-typed. Only a NUMBERS enemy can be the default: a
     *  placed one needs the corpus to resolve.
     *
     *  This is the SETTING; the numbers below are a cache of what the target
     *  said when it was picked, kept so a Rust side that never resolves the
     *  id still holds a complete fight. The UI resolves through the id
     *  (`defaultEnemy`), so re-aiming an enemy re-aims the cards that start
     *  from it. Typing over any field clears this back to "". */
    default_enemy?: string;
    hp: number;
    def: number;
    /** What the target hits for. 0 = not stated. */
    atk?: number;
    /** The target's own SPD / RES / ACC. 0 = not stated. */
    spd?: number;
    res?: number;
    acc?: number;
    level: number;
    /** "boss" | "wave" | "pvp", or "" for not chosen. */
    kind: string;
    /** The ENEMY's Ignore DEF as an attacker, a fraction. */
    ignore_def: number;
    /** The target's clamp on damage that scales on ITS OWN max HP, as a
     *  fraction of that max HP — the boss "Almighty …" passives. `null` is
     *  a real answer ("this boss does not cap"); absent means "follow the
     *  kind", which is what the per-kind SSOT default fills in. */
    max_hp_cap?: number | null;
    /** The same clamp stated in HP — the absolute cap shape (the Demon Lord's
     *  75,000, the Chimera's tier). `null`/absent both mean "none stated":
     *  unlike the fractional cap there is no per-kind default to follow,
     *  because this number belongs to a named boss rather than to a kind. */
    max_hp_cap_flat?: number | null;
  };
  /** The named enemies the optimizer offers — the user's STORED list, which
   *  may be missing built-ins it has never touched. Always read it through
   *  `namedEnemies()`, which merges the three built-in ones back in. Order is
   *  the user's. */
  enemies: NamedEnemy[];
  /** Which of the three champion places roster lists open with (the filter
   *  bar still toggles them per view), and what each of the three champion
   *  SURFACES draws a champion as. The surfaces share one component, so the
   *  view is one value each rather than a flag per renderer. */
  roster: {
    show_collection: boolean;
    show_vault: boolean;
    show_reserve: boolean;
    /** Copies of one champion wear a mark (`copyMarks.ts`). */
    tell_copies: boolean;
    view_champions: ChampView;
    view_picker: ChampView;
    view_teams: ChampView;
  };
  /** Gear lists: whether the artifacts / accessories quick filter is a
   *  radio pair (one family at a time) or two independent toggles.
   *  A screen paints before the config lands, so it falls back to
   *  `DEFAULT_GEAR_FAMILY_EXCLUSIVE` — the SAME entry in
   *  `shared/app-consts.json` that `Gear::default()` reads (SSOT #2), never a
   *  second copy of it. */
  gear: { family_exclusive: boolean; show_sfc_verdict: boolean; guard_team_gear: boolean };
  /** The app shell's left nav: which pages it hides itself on. */
  nav: { autohide: NavAutohide; resources: boolean; hidden_resources: string[] };
  /** How the app looks (Settings › Language & appearance). `theme`: the
   *  colours of its surfaces and text (`THEMES`, theme.ts); `color_blind`:
   *  the palette good and bad are told apart by (`COLOR_BLIND` in theme.ts);
   *  `clock` and `numbers`: the formats times and numbers are written in
   *  (`timeLocale` / `numberLocale`, i18n/locale.ts). */
  appearance: { theme: Theme; color_blind: ColorBlind; clock: ClockFormat; numbers: NumberStyle };
  /** The embedded SellfileCreator: whether its page is offered at all,
   *  whether the gear-feed port is opened at app start (`serve`), and whether
   *  its frame is built hidden at start so the first visit is warm
   *  (`autostart`). */
  sfc: {
    embed: boolean;
    serve: boolean;
    simple: boolean;
    autostart: boolean;
    /** A creator opened as a file in a browser may connect. */
    outside: boolean;
  };
  /** Carrying the user's own work between two PCs (Settings → Backup &
   *  sync). `dir` empty = the app's own data folder, NOT "off": the work
   *  lives somewhere either way, and naming a synced folder is what makes it
   *  reach a second PC. Mirrors `appconfig::Profile`. */
  profile: {
    dir: string;
    auto_backup: boolean;
    /** Three answers, so a union rather than a flag. Anything unrecognised
     *  reads as "prompt" in Rust — see `RESTORE_MODES` and `asRestoreMode`,
     *  which is how a hand-edited config re-enters the union on read. */
    auto_restore: RestoreMode;
    /** Smallest gap between KEPT backups. The sync copy ignores it. */
    backup_cooldown_minutes: number;
    /** Whether recorded fights are KEPT. They live in `dir` with everything
     *  else, so they travel with it — there is no separate channel any more.
     *  Off = they go to a temp folder wiped when the app closes, which is how
     *  the largest thing the app stores stops accumulating. */
    keep_fights: boolean;
  };
  /** Agent access (Settings' "Agent access" card): the MCP server and the
   *  chat window's local-model door, off by default. `token` is this
   *  machine's and never travels in a profile bundle. */
  agent: {
    enabled: boolean;
    /** The AI chat window is offered (it needs no open port). Off by
     *  default — the window is asked for, not arrived at. */
    ai_chat: boolean;
    token: string;
    allow_write: boolean;
    allow_game: boolean;
    allow_bridge_inspect: boolean;
    /** The chat's API brain (OpenAI-shaped): base URL up to `/v1`, key,
     *  model name, and the context window it is budgeted at. Empty URL =
     *  not set up. The key never reaches the webview's requests: Rust
     *  makes them (`llmRequest`). */
    api_url: string;
    api_key: string;
    api_model: string;
    api_context: number;
  };
  /** What the About box has already shown this user — mirrors
   *  `appconfig::About`. Empty `seen_version` = never opened (a first start),
   *  a version that is not the running one = the app was updated since it was
   *  last read. Both are what makes the box open by itself. */
  about: { seen_version: string };
  /** Asking for newer versions, and the one not to offer (`appconfig::Updates`). */
  updates: { check: boolean; skipped: string };
  /** The add-ons' settings (`docs/modules.md`). */
  ext?: Record<string, unknown>;
};

/** The shortest auto-finish wait: a smaller number in Settings counts as this
 *  one (`Config.optimizer.converge_seconds`). */
export const MIN_CONVERGE_SECONDS = 5;

/** The extension an exported team is written with — the save dialog's
 *  filter and the suggested filename spell the same thing once. */
export const TEAM_FILE_EXT = "team.json";

/** One exported team (mirrors `teamfile::TeamFile`). `team` is the
 *  frontend's own `PortableTeam` (src/teamFight.ts) — Rust carries it
 *  opaquely, so it is typed as unknown here and shape-guarded on the way in,
 *  exactly like a stored one. */
export type TeamFile = {
  kind: string;
  format: number;
  written_ms: number;
  app_version: string;
  /** Lifted out of the body so the import prompt can name it without parsing
   *  the plan. */
  name: string;
  team: unknown;
};

/** What a dropped file turned out to be (mirrors `dropfile::DroppedFile`).
 *
 *  `kind` is the file's OWN claim, read from its envelope — null when the file
 *  is not one this app wrote, in which case `detail` says so in words. */
export type DroppedFile = {
  path: string;
  name: string;
  size: number;
  kind: string | null;
  format: number | null;
  app_version: string | null;
  /** Why it could not be identified — a backend message (key + values);
   *  null when `kind` is set. */
  detail: UiMsg | null;
};

/** The three `profile.auto_restore` answers — spelled once, mirroring the
 *  Rust constants. */
export const RESTORE_MODES = ["prompt", "silent", "never"] as const;
export type RestoreMode = (typeof RESTORE_MODES)[number];

/** What the user reads for each answer, as CATALOG KEYS. Beside the values
 *  rather than in the card, so a fourth mode cannot be added without its
 *  label — and keys rather than English, since this file has no `t`. */
export const RESTORE_MODE_KEYS = {
  prompt: "backup.modePrompt",
  silent: "backup.modeSilent",
  never: "backup.modeNever",
} as const satisfies Record<RestoreMode, string>;

/** A config value from disk, back inside the union.
 *
 *  The config is a hand-editable TOML file, so `auto_restore` can hold
 *  anything at all. This makes the TypeScript side agree with Rust's
 *  `restore_mode()`, which reads an unrecognised value as "prompt": asking is
 *  always recoverable, loading someone else's work without asking is not. */
export function asRestoreMode(value: string): RestoreMode {
  const found = RESTORE_MODES.find((m) => m === value.trim());
  return found ?? "prompt";
}

/** The shared folder's state, as the Settings card renders it (mirrors
 *  `profile::ProfileStatus`). */
export type ProfileStatus = {
  dir: string;
  /** True when `dir` is the app's own default rather than a folder the user
   *  picked — what makes the row say so instead of just showing a path. */
  is_default: boolean;
  /** Whether fights are being kept at all (see `AppConfig.profile.keep_fights`). */
  keep_fights: boolean;
  ok: boolean;
  /** Why not — a backend message (key + values); null when ok. */
  detail: UiMsg | null;
  sync_ms: number | null;
  sync_machine: string | null;
  /** The shared copy came from ANOTHER machine and is newer than what this
   *  one last wrote — i.e. there is work waiting to be picked up. */
  incoming: boolean;
  backups: number;
  newest_backup_ms: number | null;
  /** What the archive holds, and what it weighs. One pair, not a
   *  local-vs-shared comparison: fights live in the backup folder with
   *  everything else, so there is no second copy to be out of step with. */
  fights: number;
  fight_bytes: number;
};

/** What a folder holds, for the move prompt (Rust `profile::FolderSize`). */
export type FolderSize = { files: number; bytes: number };

/** What moving the work folder did (Rust `fightarchive::MoveReport`).
 *
 *  `failed > 0` means the old folder was LEFT ALONE — a partial move never
 *  deletes the only remaining copy, so the new folder is then a copy and
 *  nothing has been lost. */
export type MoveReport = {
  moved: number;
  bytes: number;
  failed: number;
  oldRemoved: boolean;
};

/** Rows written by a restore, per table (mirrors `store::ImportCounts`). */
export type ImportCounts = {
  /** Rows REMOVED because the other PC deleted them — not part of the
   *  written total. */
  deleted: number;
  presets: number;
  builds: number;
  settings: number;
  runs: number;
  history: number;
  snapshots: number;
};

/** Rows written across every table — the twin of `ImportCounts::total()`.
 *
 *  Summed by walking the object rather than by naming the six fields, so a
 *  table added to `ImportCounts` counts here the moment it exists: a
 *  hand-written sum silently under-reports until someone remembers to extend
 *  it, and "restored 4 items" when it was 5 is not a bug anyone notices. */
export function countTotal(counts: ImportCounts): number {
  const { deleted: _removed, ...written } = counts;
  return Object.values(written).reduce((sum, n) => sum + n, 0);
}

/** How far a long read of the account is (`store::SyncProgress`). */
export type SyncProgress = {
  phase: "gear" | "stats";
  done: number;
  total: number;
  /** Of the whole read, 0 to 1. */
  share: number;
};

/** What a restore did (mirrors `profile::RestoreReport`). */
export type RestoreReport = {
  source: string;
  written_ms: number;
  machine: string;
  counts: ImportCounts;
  accounts: number;
  /** The safety snapshot taken before the import, if one was written. */
  snapshot: string | null;
  config_applied: boolean;
  /** Why the settings did NOT land, when the rows did. The restore still
   *  happened; this is the one part that did not. */
  config_error: string | null;
};

/** One restorable backup file (mirrors `profile::BackupEntry`). */
export type BackupEntry = {
  path: string;
  name: string;
  modified_ms: number;
  /** A pre-restore/pre-prune snapshot: never thinned automatically. */
  protected: boolean;
};

/** What the first clean sync after a restore cleaned up — references to gear
 *  the vault no longer holds (mirrors `profile::PruneReport`). `refused` means
 *  nothing was changed because the read could not be trusted (an empty vault),
 *  not because there was nothing to do. A `pre-prune` snapshot is written
 *  before any cleanup, so it can always be undone from Settings. */
export type PruneReport = {
  gear_tags: number;
  champion_tags: number;
  gear_checked: number;
  refused: boolean;
  /** Why it refused — a backend message (key + values), never a sentence.
   *  Render it with `uiMsg(t, …)`. */
  detail: UiMsg | null;
};

/** HOW A TEAM FIGHTS — the game's own picker boxes, each set to what the
 *  team says (mirror: Rust `heroes_selection::FightSwitches`). `quick`
 *  resolves the fight instantly with no scene; `auto` hands every move to the
 *  game (the plan is not used); `climb` starts the next stage by itself after
 *  a win; `superRaid` is one fight at double cost for double loot;
 *  `background` is drawn but not driven yet (the game's box has not been
 *  found — SSOT `heroesSelection._switchesComment`). */
export type FightSwitches = {
  quick: boolean;
  auto: boolean;
  climb: boolean;
  background: boolean;
  superRaid: boolean;
};

/** What one battle at a place costs — static data — and WHEN the game takes
 *  it: at the `start` of every try, only for a `win`, only for an
 *  `accept`ed result (retries are free), or at the `finish` of every battle,
 *  win or lose (only closing the game keeps it). `first` is a first win's
 *  price (or every battle's), `later` a later win's; `unread` = part of the
 *  price could not be read. Resources by the key the snapshot uses. See
 *  `src/placeCost.ts` and docs/battle-runs.md. */
export type PlaceCost = {
  charged: "start" | "win" | "accept" | "finish";
  first: { resource: string; amount: number }[];
  later: { resource: string; amount: number }[];
  unread: boolean;
  /** Of a `win` price, what every start takes all the same (the Iron
   *  Twins' energy: a loss keeps the key). Empty otherwise. */
  spent: { resource: string; amount: number }[];
};

/** One Faction Wars ladder a key-leg read looks at (Rust
 *  `key_state::LadderAsk`): its stage ids in order. */
export type LadderAsk = { region: string; difficulty: string; ids: number[] };

/** The highest stage won (1-based; 0 none) on one ladder (Rust
 *  `key_state::LadderBest`). */
export type LadderBest = { region: string; difficulty: string; best: number };

/** What the key legs plan from (Rust `key_state::KeyState`). */
export type KeyState = {
  /** Null: no clan boss to read (no clan). */
  clanBoss: {
    keys: number;
    maxKeys: number;
    keyHours: number;
    refreshHourUtc: number;
    startMs: number;
    /** Today's damage by tier enum name; absent = none. */
    damage: Record<string, number>;
    /** Keys spent today by tier enum name. */
    spent: Record<string, number>;
    /** The hardest tier quick battle is open for. */
    quickMax: string | null;
    /** The top chest's share of a tier's health, percent. */
    topPercent: number;
  } | null;
  factionWars: {
    /** Crypt keys by resource id; absent = 0. */
    keys: Record<string, number>;
    best: LadderBest[];
    hardOpen: boolean;
    /** Factions (HeroFraction names) whose crypt is open today; null = not
     *  read (only a leg about to play asks — it opens the map). */
    open: string[] | null;
  };
  /** Null: the tower is not open. */
  doomTower: {
    gold: number;
    silver: number;
    /** The rotation: the corpus region key. */
    region: string;
    leftSeconds: number;
    difficulties: string[];
    /** Difficulty → the stage id of the highest floor won this rotation. */
    reached: Record<string, number>;
    /** Of the secret-room ids asked, the ones won this rotation. */
    passed: number[];
    /** Of the secret-room ids asked, the ones open: their opening floor won. */
    unlocked: number[];
  } | null;
  /** Null: the city cannot be read. */
  cursedCity: {
    keys: number;
    /** Keys Amius needs: one per key stage won. */
    keysRequired: number;
    /** Every city stage won this rotation, either difficulty, Amius too. */
    passed: number[];
    /** Difficulty → the stages holding Amius's keys this rotation. */
    keyStages: Record<string, number[]>;
  } | null;
  /** Null: the forest cannot be read. */
  grimForest: {
    energy: number;
    /** Difficulty → what it holds this rotation: the committed decks (owned
     *  champion ids; empty until set), the trait cards held (card ids), its
     *  redraw tokens, charms and Grim Crowns, how due each random spawn is
     *  per zone, and its chest quest in progress ([collected, required]). */
    per: Record<
      string,
      {
        decks: number[][];
        cards: number[];
        redraws: number;
        charms: number;
        crowns: number;
        spawns: ZoneSpawns[];
        chests: [number, number] | null;
      }
    >;
    /** The difficulty the slots were read on; null when the map was not
     *  asked for (`forestMap`) or would not show it. */
    difficulty: string | null;
    /** Every slot of that map; empty when it was not read. */
    slots: ForestSlot[];
    /** The charm points the map's chest reward wants on that difficulty;
     *  null when the map was not read. */
    charmGoal: number | null;
  } | null;
  /** The Iron Twins Fortress; null (or absent) when it cannot be read. */
  ironTwins?: {
    keys: number;
    maxKeys: number;
    /** Region (corpus key) → the UTC days it is open, Sunday 0 .. Saturday 6. */
    openDays: Record<string, number[]>;
    /** Region → the highest stage won (0 = none). */
    best: Record<string, number>;
  } | null;
};

/** One Grim Forest slot as this rotation has it. `slot` is the game's slot
 *  value — its index in foggy-forest-map.json plus one; `kind` and `state`
 *  are the game's enums (that file's `elementTypes` / `slotStates`). */
export type ForestSlot = {
  slot: number;
  kind: number;
  state: number;
  stageId: number | null;
  /** The slots this one leads to this rotation (fixed links and the rotation's
   *  own); empty when the game holds no record for the slot. */
  links?: number[];
};

/** A difficulty's Golden Goblin damage tiers: each zone's thresholds
 *  (FoggyForest*Zone names, lowest first), and per goblin slot asked for
 *  (slot name) how many of its zone's tiers the account reached. */
export type GoblinTiers = {
  tiers: Record<string, number[]>;
  reached: Record<string, number>;
};

/** One Grim Forest zone's random-spawn counters, by random kind (the game's
 *  names): empty steps opened since the kind last spawned there, and the
 *  steps it still waits before it may spawn there again. */
export type ZoneSpawns = {
  zone: string;
  subZone: string | null;
  since: Record<string, number>;
  cooldown: Record<string, number>;
};

/** One row of the open picker's own price: the resource's SPRITE name and
 *  the amount — the game's figure for the battle it would start. */
export type PickerPriceRow = { sprite: string; amount: number };

/**
 * WHERE a fight is — the one type every place is spelled in: a team's Where,
 * a champion's scenario, a named enemy, the archive seed. Mirrors Rust
 * `appconfig::FightPlace` (tagged on `t`, camelCase). The three arenas have no
 * stages; every other variant carries the game's own `stageId` beside its
 * readable handles, because an id alone cannot be resolved back for every
 * shape and does not survive a corpus gap, while the handles alone lose the
 * difficulty ladder (B0(a)). `stageId` is null only for a
 * place written before the corpus could name it.
 */
export type FightPlace =
  | { t: "arena"; max_team_power: number | null }
  | { t: "arena3x3" }
  | { t: "liveArena" }
  | {
      t: "dungeon";
      /** `navigation.dungeonRegions` KEY — our spelling, never a player-facing word. */
      region: string;
      /** The corpus ladder key ("Normal", "Hard", …). */
      difficulty: string;
      /** 1-based rung on that ladder. */
      stage: number;
      stageId: number | null;
    }
  | {
      t: "clanBoss";
      boss: ClanBossKey;
      difficulty: string;
      stageId: number | null;
    }
  | {
      t: "doomTower";
      difficulty: string;
      floor: number;
      stageId: number | null;
    }
  | {
      t: "grimForest";
      difficulty: string;
      stage: number | null;
      stageId: number | null;
    }
  /** A region of a `stages`-shaped area the runner CAN open — Story, Faction
   *  Wars, Cursed City — through that area's per-region door (SSOT
   *  `areas.areaDoors`). `area` is the `AreaTypeId` the door is keyed by;
   *  `region` is the corpus key. */
  | {
      t: "stageArea";
      area: string;
      region: string;
      difficulty: string;
      stage: number | null;
      stageId: number | null;
    }
  /** A stage the app can NAME but not yet open — Siege and the coop World
   *  Boss, whose doors are unprobed (BACKLOG A16): the optimizer reads it like
   *  any other place; Play says there is no driver. `region` is the corpus
   *  key. An area gains a door in the SSOT and its places become `stageArea`
   *  instead. */
  | {
      t: "stage";
      region: string;
      difficulty: string;
      stage: number | null;
      stageId: number | null;
    };

/**
 * The numbers a named enemy states outright — a KIND of enemy ("Squishy"),
 * never one champion at one moment. Mirrors Rust `appconfig::EnemyNumbers`.
 * Every enemy number is the ENEMY's own (`spd`/`res`/`acc` included), never a
 * floor for our champion; 0 = not stated.
 */
export type EnemyNumbers = {
  hp: number;
  def: number;
  atk: number;
  level: number;
  /** "boss" | "wave" | "pvp", or "" for not chosen. */
  kind: string;
  /** The enemy's Ignore DEF as an attacker, a fraction. */
  ignore_def: number;
  spd: number;
  res: number;
  acc: number;
  /** Its clamp on max-HP-scaled damage, a fraction of its own max HP; null =
   *  no clamp, which is right for every wave and PvP enemy. */
  max_hp_cap?: number | null;
  /** The same clamp stated in HP rather than as a share — the Clan Boss's flat
   *  75,000, the Chimera's 100,000–200,000 by tier. null = no absolute cap. */
  max_hp_cap_flat?: number | null;
  /** Whether that flat cap binds the INITIAL formula value (Chimera only). */
  max_hp_cap_flat_is_initial?: boolean;
};

/**
 * One NAMED enemy — the one list behind the Enemy card's chips, the Stats
 * column's menu and Settings → Enemies (presets and
 * favorites were two lists of one thing). Either a PLACE-BOUND enemy (a
 * starred stage or champion, re-read from the corpus every time so it follows
 * the game) or a NUMBERS enemy (a kind of enemy, stated outright). Mirrors
 * Rust `appconfig::NamedEnemy`.
 */
export type NamedEnemy = {
  /** Stable identity — a built-in's ("squishy", "sturdy", "tanky") or one
   *  minted when the user made it. Separate from `label` because the label is
   *  editable: renaming a built-in must not turn it into a deletable one. */
  id: string;
  label: string;
  /** Kept out of the optimizer's menus without being removed. Every enemy can
   *  be hidden; only a user's own can be deleted. */
  hidden: boolean;
  /** The place this enemy is read from; null for a numbers enemy. Choosing a
   *  placed enemy moves Where. */
  place: FightPlace | null;
  /** With a place: which wave; null = the whole stage (every wave). */
  round: number | null;
  /** With a place: ONE champion — her type and where in the line-up she
   *  stood (two of one type can share a wave). null = the whole stage: the
   *  hardest value per axis across everyone it fields. 0 is a real slot, so
   *  absence is spelled null, never 0. */
  who: { heroTypeId: number; slot: number } | null;
  /** The stated numbers; null for a placed enemy, whose numbers come from
   *  the corpus and the stage's tuning at the moment it is chosen. */
  numbers: EnemyNumbers | null;
};

/**
 * One saved filter — what a collection screen's "Saved" menu keeps, in the
 * account's `FILTERS_FAMILY` (`decodeSavedFilters`).
 *
 * `state` is a JSON OBJECT AS TEXT, dimension id -> the value that dimension
 * held, and only the dimensions that were actually narrowing. Text, as the
 * config (TOML, no free-form map) once kept it; the backend never resolves
 * it: the vocabulary is the filter catalogs', so only `src/filters/` reads
 * or writes it (`presets.tsx`; `savedFilters.ts` drops a deleted tag).
 */
export type FilterPreset = {
  id: string;
  name: string;
  /** The filter vocabulary this was written from — `CHAMP_CATALOG` /
   *  `GEAR_CATALOG`. A saved filter is offered on every surface that mounts
   *  that catalog, and on no other. */
  catalog: string;
  /** Offered as a one-click button in the filter bar itself. */
  pinned: boolean;
  /** The character the pinned button shows (`GLYPHS` in `src/glyphs.tsx`).
   *  Empty = none chosen, and the name's first letter is drawn instead. */
  glyph: string;
  /** The snapshot; see above. */
  state: string;
  /** When it was last written, epoch milliseconds. */
  updated_ms: number;
};

/** What one piece's upgrade did, as the backend measured it.
 *
 *  One call takes a piece all the way to its target, so this covers every
 *  level crossed. `silver` is the whole run's cost — every failed attempt of
 *  every level included, since the game bills for those too. `chance` is
 *  always null on this route: the game's "Upgrade Chance" band lives on the
 *  upgrade overlay, which a command deliberately never opens. */
export type UpgradeLevelOutcome = {
  artifactId: number;
  levelBefore: number;
  levelAfter: number;
  silver: number;
  /** Not readable on the command route — always null. */
  chance: number | null;
  /** False when nothing moved, which is what running out of silver looks
   *  like from here. `levelAfter` short of the target means the same. */
  upgraded: boolean;
};

/** What the last sellfile SellfileCreator uploaded says about each piece.
 *
 *  Three states, not two. Which are reachable depends on WHICH document SFC
 *  sent: a `.hsf` is the FLATTENED output of its generator, so the marker
 *  distinguishing a safeguard-injected rule is already gone by the time the
 *  file arrives, and only keep/sell can be answered. A `.sfc` recipe document
 *  keeps it, so "safeguarded" — a safeguard decided to keep the piece —
 *  becomes answerable too. */
export type SfcVerdicts = {
  /** The uploaded file's name, for display. */
  fileName: string;
  /** How many rules the last EVALUATION produced — not a property of the
   *  received file: a `.sfc` is a recipe document whose rules are generated,
   *  with safeguard rules minted per artifact, so this moves when the gear
   *  moves.
   *
   *  Deliberately NOT on screen. It rode beside the
   *  Sellfile filters next to the receipt time, which does NOT move, and two
   *  facts with different lifetimes read as one sentence. Kept because it
   *  tells a refetch whether the answer really changed (`sameAnswer`). */
  ruleCount: number;
  /** When SFC handed us this sellfile (epoch ms) — the moment of RECEIPT, so
   *  re-running it against newer gear never makes it look fresh. 0 when a
   *  retained file predates the tag. */
  receivedMs: number;
  /** One entry per piece the sellfile judged. A piece that is ABSENT has no
   *  verdict — acquired since the upload — and must not be folded into
   *  "keep": that would dress a guess as the sellfile's answer. */
  items: SfcPieceVerdict[];
};

/** What the sellfile decided for one piece. */
export type SfcPieceVerdict = {
  id: number;
  /** True when the sellfile keeps it. */
  keep: boolean;
  /** The deciding rule's name (`RecipeName`), when it has one. Absent for an
   *  unnamed rule — the field is optional in the `.hsf` format and real
   *  exports often leave it blank — and for a piece no rule matched. */
  rule?: string;
  /** Kept, and a safeguard decided it: a rule would have sold it, no rule
   *  named it, or the only rule keeping it opted out of safeguard coverage.
   *
   *  A THIRD state, not a flavour of keep: the same test as SFC's own
   *  preview, so a piece reads the same on both. Only answerable from a `.sfc`
   *  recipe document — a `.hsf` has the marker stripped on export — so it is
   *  always false when SFC sent a compiled sellfile. */
  safeguarded?: boolean;
  /** Whether any rule matched at all. An unmatched piece is KEPT (never sell
   *  what the sellfile didn't call out) but kept by DEFAULT rather than by a
   *  decision — worth showing apart, since it marks a gap in the sellfile
   *  rather than an answer. */
  matched: boolean;
};

/** What frames the embedded creator: its file, and the launch parameters it
 *  reads from its URL — see `sfcFrameSrc`. */
export type SfcFrame = {
  /** Absolute path of the creator's HTML; null when it is not installed. */
  path: string | null;
  /** The game's player id ("um12345678") of the account to open on:
   *  the one asked for, else the running game's or the one synced last. */
  playerId: string | null;
  playerName: string | null;
  /** Our feed's address, for the creator's `?endpoint`. */
  endpoint: string;
  /** What the creator should call us wherever its UI names the application it
   *  talks to; without it it says "RSL Helper". */
  clientName: string;
  /** Whether to open the creator in its streamlined view (`[sfc] simple`). */
  simple: boolean;
};

/** What a creator reset did (`api.sfcReset`). The creator keeps its accounts,
 *  autosaves and its own settings in ITS OWN storage, which neither our page
 *  nor the config can reach — the backend clears it from inside the frame.
 *  Three outcomes, deliberately distinguishable: it cleared something, there
 *  was nothing to clear, or the frame was never open to clear. */
export type SfcResetReport = {
  /** How many of the creator's stored keys were removed. */
  removed: number;
  /** False when the creator's frame was not open, so nothing was cleared.
   *  Not an error — the caller opens the creator and asks again. */
  framed: boolean;
};

/** The gear feed SellfileCreator connects to — served from app start. */
export type SfcFeed = {
  /** True when the port actually accepts a connection (probed, not assumed). */
  listening: boolean;
  /** Whether the feed is meant to run at all (Settings), as the config reads
   *  NOW. A feed switched off is neutral, not an error — see the app bar's
   *  creator badge. */
  enabled: boolean;
  /** The port the feed is ACTUALLY serving on; null when it is not running.
   *  Differs from `port` when a newly chosen port could not be bound — the
   *  feed then stays where it was, and Settings says so beside the field. */
  boundPort: number | null;
  /** The configured port. */
  port: number;
  /** What a separately installed creator's RSL Helper setting points at. */
  endpoint: string;
};

// --------------------------------- battle -----------------------------------

/** One Chimera trial as the ENGINE holds it (`battle_trials`) — the flat,
 *  id-keyed truth, not the game panel's form/chain/tier view. `progress` and
 *  `target` are raw: damage for a damage trial (targets run to millions),
 *  a plain count otherwise. */
export type BattleTrial = {
  id: number;
  started: boolean;
  progress: number;
  target: number;
  based_on_damage: boolean;
  /** The engine's own completion witness — set = the trial is done. */
  completed_on_turn: number | null;
};

export type BattleSnapshot = {
  in_battle: boolean;
  current_round: number;
  current_turn: number;
  /** Battle-instance id of the acting unit (engine truth; 0 is VALID, −1 = unknown). */
  active_hero_id: number;
  /** Owner of the acting unit, disambiguates if ids repeat (0 = unknown). */
  active_hero_owner_id: number;
  /** What the fight IS, settled by the server before turn one — constant for
   *  the battle. Absent on recordings made before this was captured. */
  setup?: BattleSetup | null;
  teams: BattleTeam[];
};
/** A fight's identity. The seed alone does NOT reproduce it: the engine takes
 *  `warmup_random_count` draws before turn one, and a different
 *  `engine_version` is a different rulebook — which is why the three travel
 *  together. */
export type BattleSetup = {
  random_seed: number;
  stage_id: number;
  /** Super-raid factor: None 1, Double 2, Triple 3 — cost and reward scale. */
  multiplier: number;
  engine_version: number;
  warmup_random_count: number | null;
  /** SERVER-BAKED per-enemy tuning, in board-slot order. Empty when the stage
   *  tunes its enemies the ordinary way (its own rows, already in the corpus):
   *  the two mechanisms are mutually exclusive, so non-empty means this
   *  stage's real numbers exist ONLY here. */
  enemy_modifiers?: SlotModifiers[];
  /** Every champion's build, both sides, as the setup handed it over — the
   *  only place an enemy's gear exists. Absent on recordings made before it
   *  was read, and where the setup carries none (PvE enemies wear no gear). */
  builds?: SlotBuild[];
};
/** One champion's build from the battle's setup (Rust `SlotBuildView`). */
export type SlotBuild = {
  /** On the player's team. */
  ally: boolean;
  type_id: number;
  /** Which owned copy fought (ours); the enemy's own id on their side. */
  inventory_hero_id: number;
  pieces: BuildPiece[];
  masteries: number[];
  /** The awakening grade 0–6 (red stars), either side; null where the
   *  setup did not say. The unit's own field is a side flag. */
  ascend_grade?: number | null;
  /** Blessing type id; 0 = none. */
  blessing?: number;
  /** The worn relic, its level included — an enemy's exists nowhere else.
   *  `level` null: not shown (an opponent in PvP, `buildAsSeen`). */
  relic?: { type_id: number; rank: number; level: number | null } | null;
};
/** One worn piece: where, which set, how good. Its stats ride the unit's
 *  assembled stats, never the piece. */
export type BuildPiece = {
  slot: number;
  set: number;
  rank: number;
  rarity: number;
  ascend: number;
};
/** One enemy slot's server-baked tuning. Both blocks are keyed by the engine's
 *  own stat names (Health, Attack, …); the engine composes them exactly as the
 *  stage corpus rows are composed — `own × (1 + percent) + flat`. */
export type SlotModifiers = {
  /** Board slot, matching `BattleUnit.slot` on the enemy team. */
  slot: number;
  /** Champion type in that slot — what pins a capture to a line-up. */
  type_id: number;
  /** Fractions of the champion's own stat (0.65 = +65%). */
  percent: Record<string, number>;
  /** Flat points, added after the percentage. */
  flat: Record<string, number>;
};
export type BattleTeam = { index: number; is_player: boolean; units: BattleUnit[] };
export type BattleSkill = {
  name: string | null;
  type_id: number;
  cooldown: number;
  max_cooldown: number;
  level: number;
  rank: number;
  /** Raw engine metadata — kit-vs-granted discriminator research (stats.ts). */
  priority: number;
  is_starter: boolean;
  /** The game will not take a cast of it now — blocked, or a secret skill
   *  it has not unlocked yet (Gharol's Cornered Animal below half HP). */
  disabled: boolean;
};
export type BattleEffect = {
  name: string | null;
  /** The effect's FAMILY where it has one ("IncreaseAttack25", "MagmaShield"),
   *  else its KindId. The most specific NAME for it — not its art. */
  kind: string | null;
  /** Its sprite in `StatusEffectIcons` (the KindId, "StatusIncreaseAttack").
   *  Separate from `kind` because the game names an effect by family and DRAWS
   *  it by kind, and the two differ on every standard stat effect — the stat
   *  debuffs are even spelled `Reduce…` against a `Decrease…` family. Null on
   *  recordings made before this was captured; fall back to `kind` there, which
   *  is what those recordings' icons were already asking for. */
  icon?: string | null;
  category: string | null;
  type_id: number;
  turn_left: number;
  lifetime: number;
  producer_id: number;
  skill_type_id: number;
  /** Remaining shield strength on shield-type effects. */
  shield_value: number | null;
  /** Ignore-DEF fraction this effect grants, when it carries one. */
  ignore_def_value: number | null;
  /** Remaining stacks/uses for counter-based buffs (On Guard, Bone Shield). */
  counter: number | null;
  /** That counter's starting value. */
  initial_counter: number | null;
  /** Set when the effect is PROTECTED: the other side cannot take it off
   *  (the game's yellow border). Absent on recordings made before it was read. */
  protection?: EffectProtection | null;
};
/** How an effect is protected (SSOT `battle.effect._protectionComment`). */
export type EffectProtection = {
  /** A name of `battle.effect.protectionModes`: from enemies only, or fully. */
  mode: string;
  /** The chance the protection holds (0..1); null when it always holds. */
  chance: number | null;
};
export type BattleUnit = {
  /** Shown as shares of her max HP, without stats or cooldowns: an opponent
   *  as the game's own screen has her (`asSeen`, src/providers.ts). */
  shares?: true;
  slot: number;
  /** Battle-instance id — matches the snapshot's active_hero_id. */
  id: number;
  name: string | null;
  /** The game's explicit short name (HeroType.ShortName). */
  short_name: string | null;
  type_id: number;
  level: number;
  grade: number;
  ascension: number;
  owner_id: number;
  hp: number;
  damage_taken: number;
  /** Max HP destroyed off this unit — effective max = Health stat − this
   *  (never below current hp). 0/absent on old recordings. */
  destroyed_hp?: number;
  turn_meter: number;
  /** Turns THIS unit has taken (0 on recordings made before it was read).
   *  The battle-wide tick count is the snapshot's `current_turn`. */
  turn_count: number;
  /** Engine-assembled current stats (gear, aura, relic, masteries folded in). */
  stats: Record<string, number>;
  /** Engine `BaseStats` block; empty object when the field didn't resolve. */
  base_stats: Record<string, number>;
  /** The champion's OWN sheet before the fight tunes it (`PureBaseStats`).
   *  `base_stats` is already composed, so on a server-tuned stage the two
   *  differ by exactly the setup's per-slot modifiers. Absent on recordings
   *  made before this was captured. */
  pure_base_stats?: Record<string, number>;
  skills: BattleSkill[];
  status: string[];
  effects: BattleEffect[];
  relic_type: number;
  empower_level: number;
  /** Equipped blessing id (0 = none); name mapping pending static data. */
  blessing_id: number;
  /** EXACT kit skill ids in kit order (engine `_heroSkills`); empty on old recordings. */
  kit_skill_ids: number[];
  /** Which owned copy fought (our side) — the roster id; 0 or absent on
   *  recordings made before it was read. */
  inventory_hero_id?: number;
  /** The skill counters a card shows, as the shown turn starts. Absent =
   *  not read (a board played ahead, an older recording), which is not 0. */
  skill_counters?: SkillCounter[];
  /** The stats with a part destroyed until the round ends; absent as above. */
  lost_stats?: LostStat[];
  /** The stats her own counters raised in this fight; absent as above. */
  grown_stats?: GrownStat[];
};

/** A skill's counter: how far it is, and the value where it ends. */
export type SkillCounter = {
  skill_type_id: number;
  value: number;
  limit: number;
  /** Something happens at the limit; false = it only stops there. */
  fires: boolean;
};

/** One stat's destroyed part: one total, though every source stops at a
 *  limit of its own. */
export type LostStat = {
  stat: string;
  points: number;
  /** Share of the base stat in percent; null where the base is 0. */
  percent: number | null;
  /** The other side's skills that can destroy this stat. */
  sources: {
    owner_id: number;
    id: number;
    skill_type_id: number;
    /** A share of the base (0..1), or points when `flat`; null = not known. */
    limit: number | null;
    flat: boolean;
  }[];
};

/** One stat her counters raised: one total, every source with its count. */
export type GrownStat = {
  stat: string;
  points: number;
  /** Share of the base stat in percent; null where the base is 0. */
  percent: number | null;
  /** Her skills that raise this stat by a counter, at 0 counts too. */
  sources: {
    skill_type_id: number;
    /** The counter now, and where it stops; null = no limit known. */
    value: number;
    limit: number | null;
    /** One count's worth and the most it adds: a share of the base
     *  (0..1), or points when `flat`; `ceiling` null = only the limit. */
    per: number;
    ceiling: number | null;
    flat: boolean;
  }[];
};

/** One bonus source's contribution (flat points / percent fractions). */
export type BonusContribution = {
  flat: Record<string, number>;
  percent: Record<string, number>;
};

// Per-skill damage estimates (src-tauri/src/damage.rs + crates/combat) —
// these two mirror serde camelCase output, unlike the snake_case battle types.
export type EffectEstimate = {
  effectId: number;
  kind: string;
  hits: number;
  min: number | null;
  max: number | null;
  /** Condition didn't resolve — numbers are "only when …", excluded from totals. */
  situational: boolean;
  /** Condition resolved FALSE in this matchup — effect can't apply. */
  excluded: boolean;
  condition: string | null;
  chance: number | null;
  /** Formula tokens the context couldn't fill (empty = exact). */
  unresolved: string[];
};
export type SkillEstimate = {
  skillId: number;
  min: number;
  max: number;
  /** Some damage stayed unresolved/situational — the total is a floor. */
  partial: boolean;
  effects: EffectEstimate[];
  bookMultiplier: number;
  /** Affinity relation applied ("strong"/"weak"/"neutral"; null = unknown). */
  affinity: string | null;
  /** Σ applied target-DEF modifiers from grants (negative = shred). */
  defShred: number;
  /** Π applied damage-multiplier grants (1 = none). */
  dmgAmp: number;
  /** Grant skills whose contribution couldn't be resolved (estimate is a floor). */
  unmodeled: string[];
  /** The game's OWN answer (a shadow processor ran the cast): `min === max`
   *  is the damage that will land, and `answer` what else the cast does.
   *  Absent or false on a formula estimate. */
  exact?: boolean;
  answer?: ExactAnswer | null;
};
/** What an exact cast does beyond its damage on the target. */
export type ExactAnswer = {
  lethal: boolean;
  /** The target's HP after the cast, as the engine left it. */
  hpLeft: number;
  /** Every status the cast placed or failed to place, on any unit. */
  effects: ExactEffect[];
  /** The actor's own turn-meter change from the cast (an A1's +25). */
  turnMeter: number;
  /** The actor is up again right after — an extra turn. */
  extraTurn: boolean;
  healed: number;
  /** Damage across every unit the cast reached. */
  totalDamage: number;
  /** Units other than the actor that cast inside this one (an ally attack's
   *  helpers, a counter), by battle id. */
  helpers: number[];
  /** The cast was aimed at this target; false where one aimed at another
   *  reached it too (a skill that hits the whole side, asked once). */
  aimed?: boolean;
};
export type ExactEffect = {
  effectTypeId: number;
  /** The effect's label as the board names it; null when unknown. */
  name: string | null;
  targetId: number;
  applied: boolean;
  /** The engine's fail reason when not applied (0 = none). */
  fail: number;
};
/** A move of OURS to play first instead of what Auto would. */
export type ShadowPick = { skillTypeId: number; targetId: number; targetOwnerId: number };
/** The moves that follow, as a play-ahead played them (`src/playAhead.ts`). */
export type ShadowRollout = {
  rows: HistoryEntry[];
  finished: boolean;
  /** true: the enemy side fell; false: ours; null: still going. */
  won: boolean | null;
  turn: number;
  /** How many recorded commands the shadow replayed before playing ahead —
   *  the record the rows follow from. Absent on older answers. */
  replayed?: number;
  /** The fight's own turn cap (1500; Hydra 1000). Absent on older answers. */
  maxTurns?: number;
  /** Why it stopped: the fight ended, its turn cap, the moves asked for ran
   *  out with the fight still going, a newer ask took over, the shadow
   *  could not play on, or the plan gave the fight up. Absent on older
   *  answers. */
  stop?: "end" | "cap" | "budget" | "overtaken" | "stopped" | "error" | "giveUp";
  /** The Chimera trials as the shadow holds them after the moves played —
   *  the tiers those moves would land. Empty outside Chimera; absent on
   *  older answers. */
  trials?: BattleTrial[];
  /** The team's battle goal, judged on the moves played ahead (`src/playAhead.ts`);
   *  absent on a roll-out the game's Auto played, which has no battle goal. */
  battleGoal?: BattleGoalVerdict;
  /** The board the play-ahead began on — the first the shadow handed
   *  over (our turn, or the end) — for a reader with no live board of its
   *  own to list our side by (`src/playAhead.ts`). */
  board?: BattleSnapshot;
  /** WHAT CHOSE EACH MOVE OF OURS, keyed by the row's `index` (stable for
   *  the shadow's session, so rows sliced off the front as they land leave
   *  the table lined up). TS-SIDE ONLY: `src/playAhead.ts` fills it as the
   *  plan decides; the Rust commands never produce it, so a roll-out the
   *  game's Auto played has none. */
  chosenBy?: Record<number, MoveChoice>;
  /** THE BOARD IT ENDED ON, where it reached an end (given up, played out,
   *  the turn cap): the one the battle goal was judged on. No move of ours follows
   *  it, so no row keeps it — the list's closing row shows it.
   *  TS-SIDE ONLY, like `chosenBy`. */
  end?: { board: BattleSnapshot; trials?: BattleTrial[] };
  /** A STOPPED play-ahead's way on (`src/playAhead.ts`): its shadow is still
   *  open, in the state it reached. TS-SIDE ONLY, and opaque to everyone but
   *  `playAhead`, which takes it back as `resume`. */
  paused?: unknown;
};
/** What decided one move of ours played ahead, and the board it was
 *  decided on. Every move of ours has one (`src/playAhead.ts`). */
export type MoveChoice = {
  /** The skill priorities on the fired path (`EvalTrace.fired`); empty = nothing in
   *  the plan fired (the game's Auto played the move), or the move was not
   *  the plan's to decide (a Try's first move). */
  skillPriorities: string[];
  /** What the shadow PLAYED for it: the plan's cast, or null where the game's
   *  Auto played the move. What driving the plan plays on that turn while
   *  the play-ahead stands (`playedAheadTurn`, src/planDrive.ts). */
  pick: ShadowPick | null;
  /** The board's `current_turn` it was decided on — the shadow's board is
   *  the live one field for field, so this names the live turn it is for. */
  turn: number;
  /** The board the move was decided on, for every move of ours to the end
   *  of the fight. The same object the play-ahead's own timeline held, so
   *  it costs a reference. Optional: a reader still says so where one is
   *  missing rather than assuming it. */
  board?: BattleSnapshot;
  /** The trials as they stood on that board — kept with it, so a plan shown
   *  on it reads its trial steps rather than "unknown". */
  trials?: BattleTrial[];
  /** Where BEST chose the move: how many moves it tried, and the one that
   *  came next (its skill's name, else its slot, and its target). */
  best?: { tried: number; next: { skill: string; target: string } | null };
};
/** The battle goal judged on a play-ahead: whether the run would come out of this
 *  battle with the battle goal met, and what decided it — a during rule the run
 *  would give up on, an at-end rule's verdict, or the lane's OTHERWISE where
 *  no rule spoke (`atEndOtherwise`, src/plans.ts). `met` is null while the
 *  play-ahead did not reach an end. */
export type BattleGoalVerdict = {
  met: boolean | null;
  by: "during" | "atEnd" | "otherwise" | "open";
  /** The rule that decided it, where one did. */
  ruleId: string | null;
  /** The plan's GIVE UP skill priority that gave the fight up, where one did. */
  skillPriorityId?: string | null;
  /** The during rule that gave the fight up, where one did — apart from
   *  `ruleId`, which names the at-end rule that then JUDGED it. */
  gaveUpRuleId?: string | null;
  action: "giveUp" | "retry" | "accept" | "stopQueue" | null;
  /** WHAT THE RESULT SCREEN DOES with the battle, given up or played out —
   *  the at-end lane's answer (`atEndVerdict`, src/plans.ts): the deciding
   *  word, where a give-up is only the way there.
   *  Null while no end was reached or nothing could be read. */
  verdict?: "retry" | "accept" | "stopQueue" | null;
  /** The battle turn it was decided on. */
  turn: number;
};
/** A Best move setup (`appconfig::BestSetup`): the time per turn and how
 *  BEST searches aiming for the most damage. */
export type BestSetup = {
  id: string;
  name: string;
  budget_ms: number;
  /** `damageSearchOf` in `src/bestMove.ts`: depths in casts of ours
   *  (`max_depth` 0 = as the time allows), the look past a line's end and
   *  how far, what a line is judged by, the casts played before the next
   *  search, and the cut with its margin. */
  damage: {
    min_depth: number;
    max_depth: number;
    leaf: "none" | "ai" | "greedy";
    leaf_n: number;
    score: "dealt" | "expected" | "pace";
    follow: number;
    /** `follow` counts back from the line's end (`followOf`). */
    follow_from_end: boolean;
    cut: boolean;
    slack: number;
  };
};

/** Where a STEPPED shadow stands after `shadowOpen` / `shadowAdvance`: the
 *  new rows it played, why it stopped, and the whole board when a unit of
 *  ours is up — the plan decides on it (`src/playAhead.ts`). */
export type ShadowStand = {
  /** The session this stand is of — what `shadowAdvance` and `shadowClose`
   *  take back. There is one shadow and several askers: a session another
   *  ask overtook is refused, never played on or closed from under it. */
  session: number;
  /** The rows this command played; their indexes count from the open. */
  rows: HistoryEntry[];
  /** `ours`: a unit of ours is up and the plan's word is wanted; `open`:
   *  just opened, the enemy up, nothing played; the rest as
   *  `ShadowRollout.stop`. */
  stop: "ours" | "open" | "end" | "cap" | "budget" | "overtaken" | "stopped" | "error";
  turn: number;
  finished: boolean;
  won: boolean | null;
  replayed: number;
  maxTurns: number;
  /** The whole board on `ours` (the plan decides on it) and at the fight's
   *  end (the battle goal is judged on it); null otherwise. */
  snapshot: BattleSnapshot | null;
  /** That board as the board model reads it (`shadowBoard`'s answer, off
   *  the snapshot already read); null with no snapshot. */
  board?: Board | null;
  trials: BattleTrial[];
  /** What this stand took the backend, the game's side included (0 where
   *  nothing was played). */
  ms: number;
  /** Where `ms` went on an advance (zeros on any other stand). */
  parts: AdvanceParts;
};
/** What `shadowTryMany` answers: a stand per pick, the pick the copy stands
 *  on after, and — with a `first` move — that move's stand and the mark kept
 *  after it, which the picks were tried from. */
export type ShadowTries = {
  first: ShadowStand | null;
  mark: number | null;
  stands: ShadowStand[];
  at: number;
};
/** Where one advance's time went, in ms (Rust `AdvanceParts`): our cast,
 *  the enemy's moves, the arrivals read after each move, the board read at
 *  the stop, building the rows; and how many moves it played. */
export type AdvanceParts = {
  ours: number;
  /** Of `ours`, by part (`shadow_try_many` only, the bridge's own time per
   *  part): the put-back's copies, the cast, reading its results and its
   *  payloads, parsing here, and the rest of the request's wall time. */
  restore: number;
  cast: number;
  results: number;
  payload: number;
  parse: number;
  wait: number;
  /** The reply's bytes, this try's share. */
  bytes: number;
  /** Of `restore`, the copy of the state, the statistics, the record. */
  copyState: number;
  copyStats: number;
  copyRecord: number;
  /** This try's reply by part, in bytes. */
  bytesResults: number;
  bytesPayload: number;
  bytesEnemy: number;
  bytesBoard: number;
  enemy: number;
  arrivals: number;
  board: number;
  rows: number;
  moves: number;
};
export type SkillDamage = {
  skillTypeId: number;
  skillName: string | null;
  bookMultiplier: number;
  /** One estimate per requested target, in input order. */
  perTarget: SkillEstimate[];
  /** The game's own answer as a MOVE-LIST ROW per target, where a shadow ran
   *  the cast; absent on a formula estimate. */
  rows?: (HistoryEntry | null)[];
};

/** One archived fight, as the archive's index records it — enough to list,
 *  label and FILTER a fight without opening its full capture. */
export type FightDigest = {
  /** Archive key: the handle `fightArchiveOpen` takes. */
  key: string;
  startedMs: number;
  turns: number;
  /** The stage it ran on; 0 when the capture carried no setup. */
  stageId: number;
  /** The engine build — a rulebook version, so a surprising interaction can
   *  be told apart from a patch that changed it. */
  engineVersion: number;
  allies: string[];
  /** The same champions as hero TYPE ids, in board order — parallel to
   *  `allies`. The join every surface uses: the hero corpus, the name and the
   *  gear map are all keyed by it. Empty on fights archived before the field
   *  existed; those cannot seed a team plan. */
  allyTypeIds: number[];
  /** WHICH OWNED COPY fought each slot — roster ids, parallel to
   *  `allyTypeIds`, `0` where the fight did not name one.
   *
   *  A type id cannot answer this: two copies of one champion share it. The
   *  fight states the copy (`inventory_hero_id`), so seeding READS it rather
   *  than deducing it — deduction matched ascension variants and could hand
   *  two board slots the same roster champion.
   *  Empty on every fight archived before this existed; the seed then falls
   *  back to matching by type id, as it always did. */
  allyHeroIds: number[];
  enemies: string[];
  /** Enemy hero TYPE ids in board order, a champion fielded twice listed
   *  twice — the join into the hero corpus. */
  enemyTypeIds: number[];
  /** Each side's BATTLE-INSTANCE ids, parallel to the type ids — the key the
   *  move list sums a unit under (`unitKey`), so the join from a unit's
   *  totals to its slot. Empty on fights recorded before it was kept. */
  allyUnitIds: number[];
  enemyUnitIds: number[];
  hasBoss: boolean;
  /** Distinct skill type ids cast by anyone during the fight. */
  skillsCast: number[];
  /** Distinct status-effect kinds seen on the board at any point. */
  effectsSeen: string[];
  /** Whether the player's team was still standing at the last turn; null
   *  when the capture has no turns to judge by. */
  victory: boolean | null;
  /** WHAT EACH ALLY WORE, per board slot (parallel to `allyTypeIds`):
   *  `{slot: pieceId}`, empty where nothing is known.
   *  The battle carries no artifact ids, so this is read off the stored roster
   *  when the fight opens and kept here — it is what lets "from a battle"
   *  build a team wearing the build that fought, rather than whatever the
   *  champion wears now.
   *
   *  Per SLOT, never per type id: two copies of one champion are two slots,
   *  each in her own gear. Empty on fights recorded with no synced roster; a
   *  seed then falls back to current gear. */
  allyGear: Record<string, number>[];
  /** HOW EACH ALLY WAS SET UP, as the engine read them at turn one, per slot
   *  like `allyGear` (null: not read). The champion card is otherwise drawn
   *  from sheets captured at sync time, so it always describes today — wrong
   *  beside a build from last week. These are the fight's OWN numbers, with gear, aura, relic and
   *  masteries already folded in by the engine.
   *
   *  Empty on fights recorded before this existed; the card then falls back to
   *  the account's sheets, as it always did. */
  allySetup: (UnitSetup | null)[];
  /** The other side, read off the same turn, per slot (parallel to
   *  `enemyTypeIds`) — what the arena learns gear needs from. `blessingGrade` is 0: an enemy has no copy of
   *  ours to ask. Empty on fights archived before it existed;
   *  `fightArchiveDigest` re-derives it from the capture. */
  enemySetup: (UnitSetup | null)[];
  /** The team that fought it, when the APP played it — what a team's own
   *  past-battle list is filtered on. Null for a fight the app only watched
   *  and absent on fights archived before this existed; neither belongs to
   *  any team. */
  teamId?: string | null;
  /** A test fight against a clan mate's Siege defence, as the battle said;
   *  absent on fights archived before it was read. */
  friendly?: boolean;
  /** The opponent: the enemy team's owner (user id) and the name the result
   *  screen showed. Absent in PvE and on fights archived before. */
  enemyUserId?: number;
  enemyName?: string;
  /** The enemy team's exact power, as the opponent list shows it. */
  enemyPower?: number;
  /** The FARM RUN that played it (`FarmRunState.id`). A farm swaps champions
   *  between battles as they level, so neither team nor squad ties its
   *  battles together; the battle history folds a farm run into one row by
   *  this (`historyKey`). Absent for any other fight and for farm battles
   *  recorded before it was kept. */
  farmRunId?: string | null;
  /** The account the fight was played on. Absent on fights archived before
   *  it was kept: who played those cannot be told. */
  account?: string;
};

/** One champion's engine-read setup at the start of a battle, either side. */
export type UnitSetup = {
  /** The assembled stat block, by the engine's own field names — gear, aura,
   *  relic and masteries folded in. Crit stats are fractions. */
  stats: Record<string, number>;
  /** The engine's `BaseStats` — her sheet with GEAR ALREADY FOLDED IN. */
  baseStats: Record<string, number>;
  /** Her OWN sheet before gear (`PureBaseStats`): the honest base column, and
   *  what makes the gear's contribution answerable. */
  pureBaseStats: Record<string, number>;
  /** Relic type id; 0 = none. */
  relic: number;
  /** Its rank (4 = Rank4) and level from the battle's setup; 0 = not read
   *  (an older fight). */
  relicRank?: number;
  relicLevel?: number;
  /** Blessing id; 0 = none. */
  blessing: number;
  /** What she WAS at the fight — a champion levelled since must not read at
   *  today's numbers beside that day's gear. */
  level: number;
  grade: number;
  /** Blessing/awakening grade 0–6 — the red stars, and the same field
   *  `UiChampion.blessingGrade` holds.
   *
   *  Read from the ACCOUNT's own row, not off the battle: a `BattleHero`'s
   *  `DoubleAscendGrade` reads 1 for every ally and 0 for every enemy, so it
   *  states no grade. NOT the potion ascension either, which is
   *  `typeId - baseId` and is never a field anywhere. */
  blessingGrade: number;
  empower: number;
  /** Every skill outside her kit: masteries, relic and blessing grants, and
   *  a proc set's skill — the only trace of an enemy's sets. Empty on a
   *  recording without the kit list. */
  granted: number[];
  /** Her pieces as the battle's setup handed them over, either side. Empty
   *  on fights recorded before the setup was read. */
  pieces: BuildPiece[];
  /** Her mastery ids, from the same setup. */
  masteries: number[];
  /** What her LEADER's aura added, in stat points by the engine's field
   *  names; null/absent on a fight recorded before it was read. */
  aura?: Record<string, number> | null;
};

/** Archive search. Every field is optional and they AND together, so an empty
 *  filter is simply "all fights". */
export type FightFilter = {
  /** Substring over champion names on either side, case-insensitive. */
  champion?: string | null;
  skillId?: number | null;
  stageId?: number | null;
  hasBoss?: boolean | null;
  effect?: string | null;
};

/** Hero corpus row (docs/reference/data/hero-affinities.json via hero_search). */
export type HeroRow = {
  id: number;
  name: string | null;
  shortName: string | null;
  affinity: string | null;
  faction: string | null;
  rarity: string | null;
  /** Her ROLE — the game's own word for a champion's type: Attack, Defense,
   *  Health or Support (order = SSOT `heroType.roleOrder`). */
  role: string | null;
  /** Her most ascended type id (a search row is her base one). */
  topTypeId: number;
  /** An account can own her: she stands in one of the game's factions and
   *  is no boss — the Index lists only these. */
  collectible: boolean;
};

/** One stat a champion's AURA boosts. `absolute` false means `amount` is a
 *  fraction of the recipient's base stat, and the engine SUMS it with every
 *  other percent source rather than multiplying (measured live) —
 *  with the crit axes' usual exception, where a percent value adds directly
 *  (`stageAuraShifts` folds it through `addsDirectly`). `area` (an
 *  `AreaTypeId`), `element` and `faction` are the scope, null meaning
 *  unconditional. */
export type LeaderAura = {
  stat: string;
  absolute: boolean;
  amount: number;
  area: string | null;
  element: string | null;
  faction: string | null;
};

/** A champion TYPE's own sheet, before level and rank scale it — the numbers
 *  behind a stage champion, whom nobody owns. Health is the FIFTEENTH the
 *  game stores (see `heroSheetAt`); `boss` decides which of a stage's tuning
 *  rows are hers (the boss-only ones), and it is the ONLY reliable signal —
 *  a stage's own slot flags read false even for the dungeon dragon. */
export type HeroBaseStats = {
  hp: number;
  atk: number;
  def: number;
  spd: number;
  res: number;
  acc: number;
  critRate: number;
  critDmg: number;
  boss: boolean;
  /** The share of her OWN max HP this champion clamps enemy-max-HP damage to
   *  — her "Almighty …" cap passive. Absent when she carries none, which is
   *  every normal champion and the 32 bosses that genuinely do not cap. */
  maxHpCap?: number;
  /** The same clamp stated in HP — the absolute cap shape (Demon Lord,
   *  Chimera). `[maxLevel, cap]` BANDS lowest-first, because the clamp can
   *  vary with the target's level and this answer is keyed by type id alone:
   *  read the first band whose `maxLevel` is at least the target's level, and
   *  the last band for anything above the ladder. Absent when she states no
   *  absolute cap, which is every champion the fractional one answers for.
   *  Resolve it with `maxHpCapFlatAt`. */
  maxHpCapFlat?: [number, number][];
  /** Whether `maxHpCapFlat` clamps the INITIAL formula value rather than the
   *  finished hit — true only for the Chimera, the one cap family whose
   *  description says "Initial incoming damage". Serialized only when true. */
  maxHpCapFlatIsInitial?: boolean;
  /** The ascension Level and ascension raises her to — her top variant
   *  in the hero data, the one the run scores (0 for a Common with none). */
  topAscension: number;
  /** Absent when this champion has no aura (about 46% of types). */
  aura?: LeaderAura[];
  /** Her OTHER bodies, where she has any — the sheet above is the FIRST
   *  form's. A boss that swaps mid-fight (the Chimera's Ram, Lion, Viper)
   *  carries one entry per further form, each with its own numbers and its
   *  own affinity. Absent for every champion who has one body. */
  forms?: HeroFormSheet[];
};

/** One further body of a champion who has several. */
export type HeroFormSheet = {
  affinity?: string | null;
  /** The form's own role — a Mythical's second body can differ from her first. */
  role?: string | null;
  stats: Omit<
    HeroBaseStats,
    "boss" | "aura" | "forms" | "maxHpCap" | "maxHpCapFlat" | "topAscension"
  >;
};

/** One owned champion (bridge /champions ⋈ localized names ⋈ hero corpus). */
export type RosterChamp = {
  id: number;
  typeId: number;
  baseId: number;
  name: string | null;
  shortName: string | null;
  affinity: string | null;
  faction: string | null;
  rarity: string | null;
  /** Role name ("Attack"); order = SSOT `heroType.roleOrder`. */
  role: string | null;
  ascension: number;
  grade: number;
  level: number;
  empower: number;
  blessingGrade: number;
  /** Which blessing is equipped (BlessingTypeId; 0 = none). */
  blessingId: number;
  /** In-game marker/tag id (0 = none; needs the current bridge build). */
  marker: number;
  /** In the Vault. Mutually exclusive with `inReserve`; neither = collection. */
  inStorage: boolean;
  /** In the reserve vault (engine name: Bathhouse) — its own slot pool. */
  inReserve: boolean;
  locked: boolean;
  /** XP gathered inside the current level (0 at a level's start). */
  xp: number;
  /** She has learned a mastery. */
  masteries: boolean;
  /** A skill of hers is booked past level 1. */
  bookedSkills: boolean;
};

/** One event or tournament (`api.eventsNow`): the game's own
 *  title, the player's points, and the milestones of the account's band.
 *  Milestone ids run 1..n (a stop rule names one). Reward ids are the game's
 *  own black-market item or resource ids. */
export type GameEvent = {
  id: number;
  title: string;
  /** The game's state; running is the SSOT's `leveling.events.runningState`. */
  state: string;
  /** Unix ms; null when the game did not say. */
  startsAt: number | null;
  /** Unix ms; null when the game did not say. */
  endsAt: number | null;
  points: number;
  milestones: {
    id: number;
    points: number;
    /** A champion (`hero`) is named by her type id. */
    rewards: { kind: "item" | "resource" | "hero"; id: number; count: number }[];
  }[];
  /** Every point rule: the game's action, its points, and each condition
   *  object it sets, by the game's member name (`Hero`, `Dungeon`, …) →
   *  field → value (an enum by its name; a field not named means any).
   *  `src/farm/points.ts` judges them. */
  rules: {
    action: string;
    points: number;
    conditions: Record<string, Record<string, string | number | boolean | (string | number)[]>>;
  }[];
  /** Some farm could score in it: a rule pays for level-ups, rank-ups or a
   *  battle at a place a farm can stand. */
  farmable: boolean;
};

/** The game's leveling tables and the account's stock now (`api.levelingNow`). */
export type LevelingNow = {
  /** Rank → XP from level L to L+1 at index L−1. */
  xpPerLevel: Record<number, number[]>;
  /** Rank REACHED → materials it eats. */
  rankMaterials: Record<number, number>;
  /** Rank REACHED → silver. */
  rankSilver: Record<number, number>;
  /** Rank → the XP a champion of that rank gives as food, at level − 1. */
  foodXp: Record<number, number[]>;
  /** Rank → the silver feeding one champion of that rank takes. */
  foodSilver: Record<number, number>;
  /** Each stage asked for that read: the team's XP per win, the places it
   *  is split over, the energy per battle, and for an event's stage what one
   *  win gives on average (null elsewhere and while the event is not on). */
  stages: {
    stageId: number;
    heroXp: number;
    teamSize: number;
    energy: number;
    drops?: { items: Record<string, number>; gear: number } | null;
  }[];
  /** Chicken items held, by the rank each stands in for (2..5). */
  chickens: Record<number, number>;
  /** Brews held, by affinity. */
  brews: Record<string, number>;
  /** What one brew gives and the silver using it takes; null when the
   *  game data does not read. */
  brewXp: BrewXp | null;
  xpBarrels: number;
  /** The silver using one XP Barrel takes; null when it does not read. */
  barrelSilver: number | null;
  /** The account's silver now: what brews and barrels may spend. Null when
   *  it does not read. */
  silver: number | null;
  /** Null: no XP Boost on. `power` is the percent added (100 = twice). */
  xpBoost: XpBoost | null;
  /** The forge pass's XP boost, every active step summed; null: none on.
   *  Its power adds to `xpBoost`'s (measured, `leveling.md` §5). */
  passXpBoost: XpBoost | null;
  /** Every fusion recipe the game knows: the champion it makes (by type)
   *  and the champions it eats. */
  fusions: FusionRecipe[];
  /** The roster ids placed in a faction guardian slot not yet finished. */
  guardians: number[];
};

/** What one brew gives (`HeroLevelUpData`): to any champion, to one of its
 *  own affinity, and the silver using one takes. */
export type BrewXp = { xp: number; ownAffinity: number; silver: number };

/** An XP boost on now: `power` the percent added (100 = twice). */
export type XpBoost = { power: number; endsAt: number };

/** One rank-up as the command takes it (Rust `rank_up::RankUpAsk`). */
export type RankUpJob = { heroId: number; toGrade: number; materials: number[]; chickens: number };

/** One brewing as the command takes it (Rust `brew_up::BrewAsk`); affinity
 *  null: XP Barrels. */
export type BrewJob = { heroId: number; affinity: string | null; count: number };

/** One feeding as the command takes it (Rust `feed::FeedAsk`): `food` are
 *  the champions used up. */
export type FeedJob = { heroId: number; food: number[] };

/** One fusion recipe; `usageLimit` 1 = one fusion only, null = repeatable. */
export type FusionRecipe = {
  outputTypeId: number;
  outputGrade: number;
  usageLimit: number | null;
  materials: { typeId: number; grade: number; level: number }[];
};

/** Which side a skill must be aimed at — an illegal side makes the battle
 *  engine throw (the game shows its own error dialog), so casts use this. */
export type TargetSide = "enemy" | "ally" | "deadAlly" | "anyAlly" | "selfcast";

/** A skill's corpus text — the hover plate of every skill icon. */
export type SkillText = {
  name: string | null;
  description: string | null;
  cooldown: number;
  targets: string | null;
  /** A hidden helper's counter belongs to this shown skill. */
  countsFor?: number;
};

/** One unit a champion summons mid-fight (`hero_summons`). */
export type SummonedUnit = {
  /** The summoned champion TYPE — a corpus champion like any other. */
  typeId: number;
  /** How many can stand at once, where the game caps it. */
  slotsLimit: number | null;
  /** It takes the SUMMONER's level and grade rather than stating its own. */
  inheritsOwnerLevel: boolean;
};

/** A corpus-derived kit skill (hero_kit — plan authoring without a battle). */
export type KitSkill = {
  typeId: number;
  name: string | null;
  cooldown: number;
  /** 1 = the base kit, 2 = a Mythical's second form. */
  form: number;
  side: TargetSide;
  /** The skill refuses its OWN caster (Ally Protection, an HP swap) — its own
   *  axis, so an ally skill can be self-excluded living or fallen. */
  excludesSelf: boolean;
  /** Veil does not hide a target from this skill. */
  seesVeil?: boolean;
  /** A passive — never cast. Only present when passives were asked for. */
  passive?: boolean;
  /** Casting this CHANGES THE CHAMPION'S BODY — a Mythical's way into her
   *  second form, which is unreachable until it is cast. Which slot it is
   *  varies, so it is stated rather than derived. */
  metamorph?: boolean;
  /** The skill does something to the unit it is aimed at; false = the same
   *  whatever it is aimed at (an area hit, a team buff). */
  aimed: boolean;
  /** The BODY this skill belongs to, for a boss that swaps between several
   *  mid-fight (the Chimera's Ultimate / Ram / Lion / Viper). Absent for
   *  every ordinary champion, who has one. */
  body?: string | null;
};

// Battle HUD driver (half-auto execution) — src-tauri battle_* commands.
export type HudSkill = { type_id: number; selected: boolean };
export type HudInput = {
  open: boolean;
  waiting: boolean;
  auto: boolean;
  turns: number;
  skills: HudSkill[];
  /** The game paused itself near its turn cap and waits for Continue. */
  turn_limit_pause: boolean;
};
export type FlickReport = {
  acted: boolean;
  turnsBefore: number;
  turnsAfter: number;
  manualRestored: boolean;
  detail: string;
};
/** What the plan or the battle goal SAID on one turn — a kind plus its values, never
 *  a sentence: it is stored with the recorded fight, and a stored sentence
 *  has already chosen its language. The move list words it
 *  (`decisionWords`). Mirrors Rust's `Said`.
 *
 *  `skill` and `target` are names; `detail` is the backend's reason a
 *  give-up did not land (a message to render with `uiMsg`), absent when it
 *  landed. `rule` is the rule as it READ when it fired —
 *  the words, not the rule: a fight record that embedded the rule would have
 *  to follow every later change to a rule's stored shape. */
export type DecisionSaid =
  | { kind: "cast"; skill: string; target?: string }
  | { kind: "planGiveUp" }
  | { kind: "nothingFired" }
  | { kind: "notInPlan" }
  | { kind: "battleGoalGiveUp"; rule: string; detail?: UiMsg }
  | { kind: "aheadGiveUp"; detail?: UiMsg };
/** One turn's decision line, whether the skill priority it names actually
 *  FIRED, and BEST's word where BEST chose the move. */
export type Decision = DecisionSaid & { fired: boolean; best?: MoveChoice["best"] };
/** The plan's or the battle goal's word on a turn, keyed by the battle turn. */
export type Decisions = Record<number, Decision>;

export type GiveUpReport = {
  /** The battle HUD went away after the call — the fight actually ended. */
  ended: boolean;
  /** Why it did not end. Absent when it ended. Render it with `uiMsg(t, …)`. */
  detail?: UiMsg;
};
export type CastReport = {
  acted: boolean;
  /** The game does not take this skill on this target now, and nothing was
   *  sent: another move can still be cast this turn. */
  refused: boolean;
  turnsBefore: number;
  turnsAfter: number;
  detail: string;
};

/** One exact recorded cast (engine `_record.Commands`): who cast what on whom. */
export type BattleAction = {
  index: number;
  skill_type_id: number;
  producer_player_id: number;
  producer_hero_id: number;
  target_player_id: number;
  target_hero_id: number;
};

/**
 * One turn's row in the MOVE LIST (src/moveList.tsx): who acted, with what,
 * on whom, and what moved on the board because of it. Resolved in Rust (the
 * snapshots stay there — a long fight's are megabytes), except the kit
 * LABEL, which `kitBadges` derives from `actorKit` so the list and the
 * champion card can never disagree about what "A3" means.
 */
export type HistoryEntry = {
  index: number;
  /** The recorded turn (the board) this row is shown against. Several rows
   *  share one where the engine applied several commands between two
   *  snapshots — an extra turn, an ally attack's own casts. Absent on a
   *  recording older than the hook: then the row IS the turn. */
  snapshotIndex?: number;
  /** Read off the engine's own results (the plugin's hook) rather than a
   *  snapshot diff: the numbers are the game's, and a second cast in the
   *  window is its own row. */
  exact?: boolean;
  /** The allies an ally attack called in, with the skill each used — only
   *  an exact row can know them. */
  helpers?: {
    typeId: number;
    name: string | null;
    skillTypeId: number;
    skillName: string | null;
    /** The helper's kit, so its cast is labelled ("A1") like the actor's. */
    kit: [number, string | null][];
  }[];
  /** The turn this row IS — the one whose cast and HP movement it carries.
   *  `null` on the opening row, the board before anyone acted. */
  turn: number | null;
  round: number;
  /** 0 when no actor could be resolved. */
  actorTypeId: number;
  actorName: string | null;
  actorIsPlayer: boolean;
  /** The actor's battle-instance id and owner — the unit key totals are
   *  summed under (`unitKey`). */
  actorId: number;
  actorOwnerId: number;
  /** Which turn of ITS OWN this was for the actor (the boss's third), beside
   *  `turn`, which counts every unit's. 0 / absent = unknown. */
  actorTurn?: number;
  /** 0 when the window recorded no cast. */
  skillTypeId: number;
  /** The actor's kit in kit order: [type id, name]. */
  actorKit: [number, string | null][];
  /** Whom the cast named, when it named one unit. */
  targetName: string | null;
  /** The named target's type id, for its face in the move list; 0 when the
   *  cast named nobody. */
  targetTypeId: number;
  /** The actor's turn passed without a cast while crowd-controlled. */
  skipped: boolean;
  /** The cast reached EVERY living unit of each side it touched, the actor
   *  aside — the hover says "all". Absent on older recordings. */
  swept?: boolean;
  /** The Chimera trials this move landed (their ids). Absent when none. */
  trialsDone?: number[];
  /** How far this move walked each trial whose progress changed: [trial id,
   *  progress after minus before]. Only a play-ahead knows it. Absent when
   *  nothing moved. */
  trialsMoved?: [number, number][];
  /** Champions of ours a Hydra took in this move. Absent when none. */
  devoured?: MovedUnit[];
  /** Units back on the board in this move — a fallen champion revived, a
   *  Hydra head regrown. Absent when none. */
  revived?: MovedUnit[];
  /** Units that joined the board in this move — a Hydra head regrown (a
   *  new unit), a summon. Absent when none. */
  arrived?: MovedUnit[];
  /** The part of this row that ran before its unit could choose (a poison
   *  tick, a passive at the turn's start), as a row with no cast. The board
   *  the row starts on holds it (`rowsUpTo`). Absent when nothing did. */
  opening?: HistoryEntry;
  /** What each unit took (the engine's own counter, moved) and was healed
   *  for during the window. */
  deltas: {
    ownerId: number;
    id: number;
    /** Champion type, for the unit's face. Absent on older recordings. */
    typeId?: number;
    name: string | null;
    isPlayer: boolean;
    damage: number;
    heal: number;
    /** Turn meter the CAST moved, in display percent, signed. The actor's own
     *  bar is excluded (it empties by acting), and natural filling from speed
     *  never lands in this window — so this is the skill's own boost or
     *  reduction and nothing else. */
    turnMeter: number;
    /** A critical hit landed on it this row (exact rows only). */
    crit?: boolean;
    /** The masteries that fired on it this row, and how often: [mastery skill
     *  id, times] (Warmaster, Helmsmasher, Giant Slayer). Absent on older
     *  recordings; Helmsmasher only where the recording kept it. */
    procs?: [number, number][];
    /** WHO did it — the unit this is credited to: the effect's producer the
     *  engine named (an ally an ally attack called in, a passive's owner, a
     *  poisoner), else the actor. Absent on older recordings; 0 when nobody. */
    byOwnerId?: number;
    byId?: number;
    byTypeId?: number;
    byName?: string | null;
  }[];
  /** Who is credited for it: the actor for its cast, an effect's producer
   *  for a tick (SSOT `battle.tickFamilies`). */
  credits: { ownerId: number; id: number; dealt: number; healed: number }[];
  applied: EffectChange[];
  expired: EffectChange[];
  /** Units alive before the window and dead after it. */
  deaths: MovedUnit[];
};

/** A unit a move names — fell, devoured, back, joined — by its battle key:
 *  a mirror fight has two Androcs, and the row says WHICH one fell. The
 *  name is for the words. */
export type MovedUnit = {
  ownerId: number;
  id: number;
  isPlayer: boolean;
  name: string;
  /** Her champion type, for her face. Absent in a capture recorded before it
   *  was carried: the name stands alone then. */
  typeId?: number;
};

/** An effect that appeared on (or left) a unit during one turn. */
export type EffectChange = {
  unitName: string | null;
  unitIsPlayer: boolean;
  /** The unit it landed on — its face, and the key its line is grouped by.
   *  Absent on a recording older than the hook. */
  unitTypeId?: number;
  unitOwnerId?: number;
  unitId?: number;
  kind: string | null;
  name: string | null;
  /** The sprite name (the effect's own art), when the recording carried it. */
  icon?: string | null;
  category?: string | null;
  typeId: number;
  /** Turns it was placed for; 0 on an expiry. */
  turns: number;
  /** The engine tried and the unit shrugged it off — resisted or blocked. */
  resisted?: boolean;
  /** WHO did it — the unit this is credited to: the effect's producer the
   *  engine named (an ally an ally attack called in, a passive's owner, a
   *  poisoner), else the actor. Absent on older recordings; 0 when nobody. */
  byOwnerId?: number;
  byId?: number;
  byTypeId?: number;
  byName?: string | null;
};

export type TurnMeta = {
  index: number;
  turn: number;
  tick: number;
  round: number;
  unix_ms: number;
  /** Champions of ours a Hydra took at this step. Absent on older shapes. */
  devoured?: { name: string | null; type_id: number; owner_id: number; id: number }[];
};
export type FightMeta = {
  index: number;
  /** The archive key — the same handle a `FightDigest` carries, so a list of
   *  digests can mark the fight this row is. Absent on older shapes. */
  key?: string;
  started_ms: number;
  turns: number;
  /** How many engine records the recorder holds — moves when the RECORD
   *  grows, which the live board cannot say. Absent on older shapes. */
  moves?: number;
  opponent: string;
  /** Where it ran — the game's own stage id, 0 when the capture carried no
   *  setup. The Battle picker names a fight by its PLACE, and it holds this
   *  list long before the archive digests load, so this is what keeps the
   *  control and the list it opens from spelling one fight two ways. */
  stage_id: number;
  /** The Super Raid factor it ran at (1 = none); 0 or absent = not read. */
  multiplier?: number;
  /** The result screen's per-champion table (the game's OWN damage dealt,
   *  taken and healing), read when the finish dialog came up; empty when
   *  it was not seen. */
  result?: HeroResult[];
  /** The team that fought, when the APP played it. Absent for a fight it only
   *  watched — the user played that one themselves. */
  team_id?: string | null;
  /** Did it win? The RESULT SCREEN's own verdict where it was read, else the
   *  board (every enemy down on the last recorded turn) as a fallback.
   *  `null` where neither could answer — an unknown outcome is never drawn
   *  as a loss.
   *
   *  Only meaningful for a fight that has ENDED: a running fight has no
   *  result screen yet and its last recorded turn still has the enemy
   *  standing, so this reads `false` mid-fight. Check the fight is over
   *  before drawing it. */
  won?: boolean | null;
};
export type HeroResult = {
  entity_id: number;
  base_type_id: number;
  dealt: number;
  taken: number;
  healed: number;
  dead: boolean;
};

// ---------------------------------- arena -----------------------------------

/** Which enemy list (mirrors Rust `autopilot::arena::ArenaKind`). */
export type ArenaKind = "classic" | "tagTeam";

/** One enemy as the arena's list shows them (Rust `ArenaEnemy`). */
export type ArenaEnemy = {
  row: number;
  userId: number;
  name: string;
  /** The enemy's clan tag; empty, or absent from an older list, when none
   *  is read. */
  clan?: string;
  /** Their clan's full name, read with the tag; absent where none is. */
  clanName?: string;
  /** Exact defence power (Tag Team: all three teams). */
  teamPower: number;
  /** The whole account's power. */
  accountPower: number;
  /** How our last battle against them ON THIS LIST went. */
  status: "none" | "lost" | "won";
  playable: boolean;
  /** Their defence teams, champions by grade-free type id. */
  teams: number[][];
};

/** When an arena's list last changed and when its free one comes back. Any
 *  new list, free or paid, by the app or by hand, moves `refreshedMs`. */
export type FreeRefresh = {
  /** The last new list (unix ms). */
  refreshedMs: number;
  /** Seconds until the free list comes back (negative = overdue). */
  secs: number;
};

/** An arena's enemy list (Rust `ArenaBoard`). */
export type ArenaBoard = {
  kind: ArenaKind;
  enemies: ArenaEnemy[];
  freeRefresh: boolean;
  /** The game's own countdown text to the next free list. */
  freeRefreshIn: string;
  /** Seconds until the free list comes back (negative = overdue), off the
   *  model; null when unread. */
  freeRefreshSecs: number | null;
  /** When the list last changed (unix ms), off the model; null when unread. */
  refreshedMs: number | null;
  refreshGems: number | null;
  tokens: number | null;
};

/** What a look for a Grim Forest level-up's trait cards came to (Rust
 *  `CardOffer`): no offer up; cards wait that no pop-up shows; an offer is up
 *  whose cards do not read; the card ids offered. */
export type CardOffer = "none" | "unshown" | "unread" | { cards: number[] };

/** One row of the game's arena log (Rust `DefenceRow`): a battle someone
 *  else started against our defence, or (`mine`) our own attack — a
 *  routine's or one played by hand. Champions by GRADED type id, as the
 *  game's log names them. */
export type DefenceRow = {
  userId: number;
  name: string;
  atMs: number;
  /** We started it. */
  mine: boolean;
  /** From our side: true = the defence held (`mine`: we won). */
  won: boolean | null;
  points: number | null;
  /** The other side's teams: the attackers, or (`mine`) the defence we attacked. */
  attackers: number[][];
  /** Tag Team: each round from our side. */
  rounds: (boolean | null)[];
  /** The other side's exact power, summed over Tag Team's three; null where
   *  the row's setup carried none. */
  power?: number | null;
  /** Their clan's tag and full name as the game holds them now; empty, or
   *  absent from an older build, when none is known. */
  clan?: string;
  clanName?: string;
};

/** A mode's gate as the game answers it (Rust `gamelink::Gate`). */
export type Gate = { open: boolean; level: number | null };

/** One of the game's saved PvP teams (Rust `SavedTeam`). */
export type SavedTeam = { id: number; name: string; position: number; heroIds: number[] };

/** One battle of a Tag Team series (Rust `ArenaRound`). */
export type ArenaRound = {
  won: boolean | null;
  points: number | null;
  playerPower: number | null;
  enemyPower: number | null;
  /** The round's champion tables, ours then theirs — what a quick series
   *  leaves, since it records no fight. */
  heroes: ArenaResult["heroes"];
};

/** A refill's answer (`autopilot::arena::RefillOutcome`): a held one used
 *  (`item`) or gems spent, the tokens before and after. */
export type RefillOutcome = {
  item: boolean;
  gems: number;
  tokensBefore: number;
  tokensAfter: number;
  itemValidTillMs: number | null;
};
export type LiveQuest = { progress: string; ready: boolean };
export type LiveArenaState = {
  open: boolean;
  /** The game's countdown text; while open, until it closes. */
  timer: string;
  timerSecs: number | null;
  tokens: number | null;
  dailyBattles: LiveQuest;
  wins: LiveQuest;
  /** Rewards ready to collect, every quest together. */
  ready: number;
  /** The day's sessions as [open, close) minutes of the UTC day; empty when
   *  the schedule could not be read. */
  periods: [number, number][];
};
/** One draft call as the draft checks it: a team's `DraftCall`, `or` for
 *  "any line", its lines' champions grade-free, and `ids` what THEN names —
 *  hero ids to pick or lead, grade-free type ids to ban, first first. */
export type LiveDraftCall = { or: boolean; lines: LiveLine[]; then: DraftAct; ids: number[] };
export type LiveDraftPlan = {
  pool: number[];
  bans: number[];
  leaders: number[];
  calls: LiveDraftCall[];
  /** A team that picks by roles: each role's count and members (hero ids),
   *  top first. Empty: the pool's order alone. */
  roles: { count: number; ids: number[] }[];
  /** The roles go round by round (one of each first), not top role first. */
  rolesEach: boolean;
};
export type LiveDraftOutcome = {
  /** Our five, hero ids. */
  ours: number[];
  /** Theirs, grade-free type ids. */
  theirs: number[];
  /** The champion of theirs banned (type id) — by us, or the game for us. */
  banned: number | null;
  /** Our leader (hero id) — ours, or the game's choice. */
  leader: number | null;
  /** Their ban: the champion of ours (hero id) they took out. */
  theirBan: number | null;
  /** Their leader (type id). */
  theirLeader: number | null;
  picksByGame: number;
  /** The calls that fired (their index in the plan), in the order they acted. */
  fired: number[];
  /** We picked first; null = never seen. */
  weFirst: boolean | null;
  /** Every pick, ban and leader of both sides, in the order seen. */
  steps: LiveDraftStep[];
  /** Both sides as the draft opened (`us.userId` is never read). */
  us: LiveDraftSide;
  them: LiveDraftSide;
  league: number | null;
};
export type LiveDraftSide = {
  userId: number | null;
  name: string | null;
  level: number | null;
  /** Live Arena points before the battle, and the season's. */
  points: number | null;
  seasonPoints: number | null;
  /** Their clan; null without one (and for us). */
  clan: LiveDraftClan | null;
  /** How often they finished first, ever and this season. */
  firstPlaces: number | null;
  firstPlacesSeason: number | null;
  /** Their account's power. */
  accountPower: number | null;
  /** Their Live Arena wins and losses, ever and this season. */
  wins: number | null;
  losses: number | null;
  seasonWins: number | null;
  seasonLosses: number | null;
};
/** Power and rank are the game's own display strings ("838.17M"). */
export type LiveDraftClan = {
  name: string;
  tag: string;
  level: number | null;
  power: string;
  rank: string;
};
/** Where a step of ours came from: a draft call (its index), the plan's
 *  order (pool, bans or leaders; its index), the roster's own order, or
 *  the game when the turn ran out. */
export type LiveStepBy =
  { k: "call"; i: number } | { k: "order"; i: number } | { k: "roster" } | { k: "game" };
export type LiveDraftStep = {
  kind: "pick" | "ban" | "lead";
  /** Our step: our pick, our ban (of theirs), our leader. */
  ours: boolean;
  /** A hero id where the champion is ours (picked, led, or banned by
   *  them), else 0. */
  heroId: number;
  /** Grade-free type id. */
  typeId: number | null;
  /** ms after the draft opened. */
  atMs: number;
  by: LiveStepBy | null;
};
export type LiveResult = {
  /** Out of time is a plain loss. */
  won: boolean | null;
  points: number | null;
};

/** What the arena's result screens said (Rust `ArenaResult`). */
export type ArenaResult = {
  /** The battle — Tag Team: the series (two of three). */
  won: boolean | null;
  /** Net arena points. */
  points: number | null;
  enemyName: string | null;
  enemyPower: number | null;
  playerPower: number | null;
  quick: boolean;
  /** Tag Team: each battle in order; Classic: empty. */
  rounds: ArenaRound[];
  /** Classic: the result screen's champion tables, ours then theirs — what a
   *  quick battle leaves, since it records no fight. Tag Team: empty. */
  heroes: { typeId: number; ally: boolean; dealt: number; taken: number; healed: number }[];
};

/** The store families a page loads on its own (Rust `OWN_FAMILIES`). */
export type OwnFamily =
  | typeof ROUTINES_FAMILY
  | typeof ARENA_LOG_FAMILY
  | typeof LEG_LOG_FAMILY
  | typeof FILTERS_FAMILY
  | typeof FARMS_FAMILY
  | typeof FOOD_SETTINGS_FAMILY
  | typeof FARM_RUNS_FAMILY
  | typeof FARM_GEAR_FAMILY
  | typeof CONDITION_TEMPLATES_FAMILY
  | typeof COPY_NUMBERS_FAMILY;

/** What a team test fielded (mirrors Rust `BattleTestReport`). */
export type BattleTestReport = {
  dialog: string;
  heroIds: number[];
  /** Champions the account owns no copy of — skipped. */
  missing: string[];
  /** A fight was already running: nothing fielded, nothing started — the
   *  caller simply drives its turns from here. */
  joinedRunningFight: boolean;
};

// ----------------------------------- sell -----------------------------------

export type SellOutcome = {
  sold: number[];
  skipped: { id: number; reason: string }[];
};

// ----------------------------------- equip ----------------------------------

/** One slot's move. `action` is "none" when the piece is already worn. */
export type EquipStep = {
  slot: number;
  artifactId: number;
  /** The piece this one pushes out (0 = the slot was empty). */
  displaced: number;
  /** Champion the piece is taken from (0 = it was in the vault). */
  fromHero: number;
  action: string;
  /** Confirmed against the game's equip map after the command ran. */
  done: boolean;
  error?: string | null;
};
/** `planned` = a preview; nothing was changed. */
export type EquipOutcome = {
  planned: boolean;
  /** How the build was applied, or on a preview how it would be: `bulk` the
   *  two-command route (the game's own preset machinery — one deactivate per
   *  champion involved, then one activate for every slot), `walk` slot by
   *  slot, or `bulk+walk` those two commands plus a repair pass over what
   *  they did not land. A near-full vault is what forces the slow road. */
  route: string;
  steps: EquipStep[];
};
/** The live-poll hold every equip takes (`holdLiveSync` in AppState), named
 *  ONCE: the dialog's walk and the queue's auto-equip share it, so the two
 *  spellings have to be the same string or each parks a poll the other leaves
 *  running. Counted, so whichever finishes first does not release the other's
 *  hold. */
export const EQUIP_SYNC_HOLD = "equip";

/** Every piece an equip actually TOUCHED, de-duplicated — what the store has
 *  to re-read to describe the account again (`api.storeRefreshAfterEquip`).
 *
 *  Two per moved slot: the piece that LANDED and the one it pushed out. A
 *  piece taken off another champion needs no third id — it is the one that
 *  landed, seen from the other side, and its row carries its own new owner.
 *  A step that moved nothing (already worn, refused, failed) touched no piece,
 *  so it contributes none: asking for rows nobody moved would cost
 *  main-thread time to learn what the store already says. */
export function touchedPieceIds(outcomes: EquipOutcome[]): number[] {
  const ids = new Set<number>();
  for (const outcome of outcomes) {
    for (const step of outcome.steps) {
      // `action: "none"` is a slot already holding its wanted piece, and a
      // step that errored may never have reached the game — neither is
      // evidence that anything moved.
      //
      // `done` is the game's OWN confirmation, read back off its equip map
      // after the command ran, and it is the only one of the three that
      // says the piece is where we think it is. A step that neither errored
      // nor was refused can still come back unconfirmed, and the ids of one
      // are not evidence: the refresh stamps the game's counters as "the
      // store matches the game", so a row read for a move that did not land
      // would silence every later sync over a vault that really did differ.
      // Unconfirmed, the refresh declines and the next sync walks — slow,
      // never wrong.
      if (step.action === "none" || step.error || !step.done) continue;
      for (const id of [step.artifactId, step.displaced]) if (id > 0) ids.add(id);
    }
  }
  return [...ids];
}

/** A slot of an equip that did not land. A slot already holding its piece
 *  (`action: "none"`) never failed, whatever it says. */
export const equipStepFailed = (s: EquipStep) => s.error != null && s.action !== "none";

/** What the store does after an equip moved pieces in the GAME: the vault's
 *  tag is marked moved (the gear arrives on the next sync), then the pieces
 *  the equip touched are re-read, so that sync has no whole-vault walk to do.
 *
 *  ORDERED and awaited: fired and forgotten they race each other — the
 *  refresh rewrites the vault family (moving `updated_ms` itself) while the
 *  touch marks the copy it replaced, so whichever settled last decided what
 *  the stale-gear readings were keyed on, and a touch landing after the
 *  refresh re-stales a vault the refresh had just brought current. Mark
 *  FIRST: a refresh that lands writes a newer tag over the mark (the move
 *  stays marked), and one that fails or changes nothing leaves the mark as
 *  the only word that gear moved. Every equip path goes through here, so
 *  there is one order. Awaited,
 *  a caller does not report an equip while the store is still mid-patch.
 *  Neither failing is an error: the next sync walks — slow, never wrong. */
export async function storeAfterEquip(accountId: string, outcomes: EquipOutcome[]): Promise<void> {
  await api.storeTouchVault(accountId).catch(() => {});
  await api.storeRefreshAfterEquip(accountId, touchedPieceIds(outcomes)).catch(() => {});
}

/** One champion's slice of a batch preview: her plan, or why she has none. */
export type EquipBatchPlan = {
  heroId: number;
  outcome: EquipOutcome | null;
  error: string | null;
};

// -------------------------------- try-fitting -------------------------------

/** A piece the game would not hang on the rack, and why. */
export type SkippedPiece = {
  artifactId: number;
  reason: UiMsg;
};
/** What a try-fitting run did. Nothing was equipped — the rack is a preview,
 *  and the game's own Equip button stays the user's. */
export type FittingReport = {
  heroId: number;
  /** Pieces confirmed on the rack. */
  staged: number[];
  /** Pieces the build names that she ALREADY wears — left off the rack on
   *  purpose, so the empty slot shows her own piece through it. */
  kept: number[];
  /** Pieces that did not land. Staging is best-effort, so a refusal here does
   *  not mean the rest failed. */
  skipped: SkippedPiece[];
  /** The fitting room had to be switched on. */
  openedCheckroom: boolean;
  /** The preset manager was up and gave way. */
  closedPresetManager: boolean;
};

// --------------------------------- sell staging ------------------------------

/** The two gear families a sell round is one of, in the game's own tab
 *  order — the wire spelling Rust's `sell_stage::Family` mirrors. The UI's
 *  `GearFamily` is this type: one concept, one spelling. */
export const SELL_FAMILIES = ["artifacts", "accessories"] as const;
export type SellFamily = (typeof SELL_FAMILIES)[number];
/** What a sell-staging sync did. Nothing was sold: the game's own Sell button
 *  and its confirmation stay the user's. */
export type SellStageReport = {
  family: SellFamily;
  heroId: number;
  /** Pieces the game now shows ticked. */
  staged: number[];
  /** Pieces the sync took the tick OFF (ticked in game, no longer selected). */
  unstaged: number[];
  /** Selected pieces that got no tick, each with its reason. */
  skipped: SkippedPiece[];
  /** The game's own count and silver total for the ticks. */
  count: number;
  priceSilver: number;
  /** The Equipped filter had to be switched on (a selected piece is worn). */
  equippedFilterOn: boolean;
  /** Sell mode had to be entered. */
  enteredSellMode: boolean;
};
/** Where the game's sell mode stands. */
export type SellStatus = {
  panelOpen: boolean;
  sellMode: boolean;
  family: SellFamily | null;
  count: number;
  priceSilver: number;
  /** The piece whose info panel is open in the gear panel, OUTSIDE sell
   *  mode — the player's tap, or what `sellShow` opened — and what Mirror
   *  selects in the Gear screen. Null with nothing open, or in sell mode. */
  selectedArtifactId: number | null;
};
/** Where the game's gear panel most likely lists a piece — its set, and an
 *  accessory's faction lock — so `sellShow` starts at that group instead of
 *  walking the tab from the top (mirrors Rust `GroupHint`; a miss only
 *  costs time). */
export type SellGroupHint = { set: number; faction: number };

// ------------------------- account store + optimizer -------------------------

export type StoreSyncReport = {
  account_id: string;
  label: string | null;
  artifacts: number;
  champions: number;
  oracle_ok: number;
  oracle_failed: number;
  /** Of `oracle_ok`, champions whose stored stat sheets were reused because
   *  their game row was unchanged — the incremental sync's saved work. */
  oracle_reused: number;
  league: string;
  last_sync_ms: number;
  /** Whether the sync wrote anything the store did not already hold. False
   *  both for a skipped probe and for a bulk read that came back identical —
   *  the common case on a quiet account, where silver spend alone buys a
   *  read every few seconds. Store-reading screens reload only when true. */
  changed: boolean;
  /** Set when this sync ALSO reconciled a restored profile against the vault
   *  as it really is — present only on the first clean sync after a restore.
   *  `refused: true` means nothing was changed because the vault looked wrong
   *  (a partial read), which is the case worth telling the user about. */
  pruned?: PruneReport | null;
};

/** One running game (`games_open`). */
export type OpenGame = {
  pid: number | null;
  /** Null while the game carries no bridge. */
  port: number | null;
  account_id: string | null;
  name: string | null;
  /** The game the app is connected to. */
  connected: boolean;
};

/** An account whose game is open. */
export type AccountInGame = {
  account_id: string;
  name: string | null;
  /** This window shows that game. */
  here: boolean;
  /** Another window shows it. */
  elsewhere: boolean;
};
/** What the start of an account's game is doing (`ACCOUNT_START_EVENT`). */
export type AccountStartProgress = {
  /** Null: whichever account the user picks. */
  account: string | null;
  step: "launcher" | "pick" | "game" | "login";
};
/** A game that was started, with the account logged into it: null when it did
 *  not log in in time, and it may be another than the one asked for. */
export type AccountStarted = { account_id: string | null; name: string | null };
/** Where an account came up. */
export type ShownIn = "this_window" | "other_window";

export type StoreAccountRow = {
  account_id: string;
  label: string | null;
  last_sync_ms: number;
  /** Pieces and champions the store holds for the account. */
  artifacts: number;
  champions: number;
  /** When it came in from an account file; 0 (or absent) = the user's own. */
  imported_ms?: number;
};

/** What each part of an account file would weigh, about (`accountfile::Preview`). */
export type AccountExportPreview = {
  account_bytes: number;
  arena_bytes: number;
  log_bytes: number;
  fights: number;
  fight_bytes: number;
};

/** The parts of an account file the user picks; the account itself and the
 *  app's settings always go. */
export type AccountFileParts = { arena: boolean; logs: boolean; fights: boolean };

export type AccountExported = { path: string; name: string; bytes: number };

/** What an account file says about itself (`accountfile::Peek`). */
export type AccountFilePeek = {
  app_version: string;
  written_ms: number;
  account_id: string;
  /** The in-game name. */
  label: string | null;
  last_sync_ms: number;
  champions: number;
  pieces: number;
  teams: number;
  cpu: string;
  cpu_cores: number;
  optimizer_cores: number;
  auto_finish: boolean;
  converge_seconds: number;
  arena: boolean;
  logs: number;
  fights: number;
  note: string;
  /** The name an earlier import of this account has here. */
  imported_as: string | null;
};

/** One saved build row (build payload is the solver's Build JSON). */
export type StoredBuild = {
  id: string;
  championId: number;
  name: string;
  locked: boolean;
  build: unknown;
  updatedMs: number;
};

/** The full per-account store dump (families are raw bridge payloads). */
export type StoreDump = {
  accountId: string;
  label: string | null;
  lastSyncMs: number;
  artifacts: unknown;
  champions: unknown;
  bonuses: unknown;
  /** App-own tags — the champion + gear tags (frontend-shaped, see
   *  model.ts Tags). */
  tags: unknown;
  /** What this app's own upgrade runs did — silver spent and where the
   *  milestone rolls landed (frontend-shaped, see gearStats.ts). */
  gearStats: unknown;
  /** The store family that holds the TEAMS (frontend-shaped; decodes into
   *  `AccountData.teams`). */
  teams: unknown;
  /** The optimizer's run queue (frontend-shaped, see optimizer/queue.ts). */
  optimizerQueue: unknown;
  /** Optimizer UI state (frontend-shaped: last selected champion). */
  ui: unknown;
  /** When each piece and champion was last used in a recorded fight (Rust
   *  `usage.rs`; decodes into `AccountData.usage`). Absent from an older
   *  backend or a mock, which reads as nothing used. */
  usage?: unknown;
  builds: StoredBuild[];
  settings: Record<string, unknown>;
  /** Named optimizer configs, newest first (frontend-shaped payload — see
   *  model.ts OptimizerPreset). */
  presets: StoredPreset[];
  /** Each champion's last finished run, keyed by champion id (frontend-shaped
   *  — see model.ts SavedRun). */
  runs: Record<string, unknown>;
  /** When each heavy family was last written to the store. The dump is rebuilt
   *  per call, so nothing in it has stable identity — these tags are what
   *  `decodeAccount` memoizes on. Absent (0) degrades to a full decode. */
  familyMs?: Record<HeavyFamily, number>;
};

/** THE heavy-family list — the one TS spelling of which dump families ride
 *  the `known`/`unchanged` dedup. `knownOf`, `mergeKnownFamilies` and the
 *  types above all derive from it: a family added here but missed in the
 *  Rust side merely ships in full (fail-safe), while a TS-side mismatch used
 *  to decode the `unchanged` marker as an empty family — the drift this
 *  constant exists to kill. (Rust spells the list once in `KnownFamilies` /
 *  `store_get_from`, pinned by the store's known-families test.) */
export const HEAVY_FAMILIES = ["artifacts", "champions", "bonuses"] as const;
export type HeavyFamily = (typeof HEAVY_FAMILIES)[number];

/** The heavy families a caller already holds, by their `familyMs` tag — the
 *  argument to `storeGet`. `accountId` scopes it: tags say nothing about a
 *  DIFFERENT account, and the backend ignores them unless it matches. */
export type KnownFamilies = { accountId: string } & { [K in HeavyFamily]?: number };

/** A heavy family the backend left out because the caller already has it. */
type UnchangedFamily = { unchanged: true };

function isUnchanged(v: unknown): v is UnchangedFamily {
  return typeof v === "object" && v !== null && (v as UnchangedFamily).unchanged === true;
}

/** Splice the previously-held families back into a dump that omitted them, so
 *  `decodeAccount` always sees a COMPLETE dump and needs no notion of a
 *  partial one. Returns null if a family came back `unchanged` but the held
 *  dump cannot supply it — the caller must then re-ask without `known`
 *  rather than decode a vault-less account as an empty one. */
export function mergeKnownFamilies(dump: StoreDump, held: StoreDump | null): StoreDump | null {
  if (!HEAVY_FAMILIES.some((f) => isUnchanged(dump[f]))) return dump;
  if (!held || held.accountId !== dump.accountId) return null;
  const merged = { ...dump };
  for (const f of HEAVY_FAMILIES) {
    if (!isUnchanged(merged[f])) continue;
    if (isUnchanged(held[f])) return null;
    merged[f] = held[f];
  }
  return merged;
}

/** One optimizer-history row as the store LISTS it: the row's own columns plus
 *  the small frontend-shaped `meta` payload (see optimizer/history.ts). The
 *  full entry — settings and builds — is a separate fetch on pick. */
export type StoredHistoryRow = {
  id: string;
  championId: number;
  finishedMs: number;
  meta: unknown;
  /** Pinned by the user: outlives the cap, Clear all and its own ✕. */
  locked?: boolean;
};

/** A named optimizer config as the store returns it: the row's own columns
 *  plus the opaque frontend payload (settings, optionally that run's
 *  results). */
export type StoredPreset = {
  id: string;
  name: string;
  /** The champion the config was built for — a label, not a pin. */
  championId: number | null;
  preset: unknown;
  updatedMs: number;
};

// Solver wire types (crates/optimizer serde; snake_case fields). The run and
// the pool build entirely in Rust off the account store — the frontend only
// sends (account, champion, persisted settings JSON) and renders the result.
export type SolverStatLine = { stat: number; flat: boolean; value: number };
export type SolverPiece = { id: number; slot: number; set: number; lines: SolverStatLine[] };
export type SolverBuild = {
  score: number;
  piece_ids: number[];
  /** Chosen ascension theorycraft variant per piece ("statId:flat|pct"),
   *  aligned with `piece_ids` — null where the real ascension was kept. */
  ascends: (string | null)[];
  /** Chosen upgrade shape per piece (pool transforms), aligned with
   *  `piece_ids` — null where the piece's real level/ascension was kept. */
  shapes: ({ level: number; ascend: number } | null)[];
  totals: number[];
  gear: number[];
  sets: [number, number][];
  /** Expected damage of this sheet (null unless the run scored Damage). */
  damage: number | null;
  /** Tie-break key values, best-high, in the run's breaker order — what the
   *  solver ranked by inside the tie zone. Empty without breakers; absent on
   *  everything stored before tie tolerance existed. */
  keys?: number[];
  /** Which SET SETUP produced this build (0-based; F5b). Tagged frontend-side
   *  after each setup's search — the solver knows nothing of setups, it just
   *  runs once per setup with that setup's required/banned sets. Absent on
   *  builds from a single-setup run and on everything stored before setups
   *  existed, which reads as "the only setup". */
  setup?: number;
  /** Which GRANT VARIANT (blessing + relic pairing) produced this build,
   *  0-based, tagged frontend-side exactly like `setup` — the solver is told
   *  one pairing per call and knows nothing of the stack. Absent on a run with
   *  a single pairing and on everything stored before variants existed, both
   *  of which read as "the only pairing". */
  grant?: number;
};
/** Per-slot dominance accounting: candidates that passed the filters vs the
 *  ones actually worth searching (not beaten in every scored stat by a
 *  same-set piece). */
export type SlotReduction = { slot: number; candidates: number; kept: number };
export type SolverOutcome = {
  builds: SolverBuild[];
  evaluated: number;
  /** Candidate bound checks — the search's true work rate. */
  checked: number;
  complete: boolean;
  /** The tie tolerance the run RANKED with, a FRACTION of the best score
   *  (0 = plain raw-score ranking) — carried on the result so a merged
   *  stack re-ranks the union the same way (`rankBuilds`). Absent on runs
   *  stored before tie tolerance existed, which reads as 0. */
  tie_tolerance?: number;
  /** Share (0..1) of the whole space the exhaustive pass SETTLED — explored
   *  or provably cut. 1 whenever `complete`; on a run that stopped early it
   *  is what the builds are actually worth, and it is routinely under a
   *  percent on a floored damage run. 0 when the run never reached that
   *  pass, which is the honest reading: nothing was proved. */
  covered: number;
  reduction: SlotReduction[];
};
/** One run performs several sequential walks — the stage names let the UI
 *  explain why `covered` restarts instead of looking broken. */
export type SearchPhase = "prepare" | "seed" | "exhaustive";
/** covered = share of the search space settled (explored or provably cut) —
 *  PER WALK: it restarts whenever `phase` advances. */
export type OptimizerProgress = {
  evaluated: number;
  /** Candidate bound checks — what "per second" honestly measures. */
  checked: number;
  best: number;
  covered: number;
  phase: SearchPhase;
};
export type PoolDropped = {
  slotDisabled: number;
  ascensionLocked: number;
  /** Accessories locked to another faction — never wearable by this champ. */
  factionLocked: number;
  setExcluded: number;
  /** Required sets fill every slot they can occupy — other-set pieces there
   *  can never be worn. */
  setNotRequired: number;
  ownerExcluded: number;
  tagProtected: number;
  /** Barred by id — a protected team's snapshot piece (worn or in the vault),
   *  "never use" gear tags, or the run queue's reservation ledger. */
  pieceProtected: number;
  /** Outside the "use only gear tagged …" narrowing. */
  tagFiltered: number;
  mainNotAllowed: number;
  mainNarrowed: number;
  /** Unclaimed inbox gear, with "search inbox gear" off (the default). */
  inboxExcluded: number;
};
/** Per-piece drop reason (serde camelCase of pool::DropReason) — the piece
 *  inspector's "filtered out" verdicts; PoolDropped stays the summary. */
export type PoolDropReason = keyof PoolDropped;
export type PoolReport = {
  owned: number;
  total: number;
  perSlot: [number, number][];
  dropped: PoolDropped;
  /** (piece id, reason) for every piece a filter removed. */
  droppedPieces: [number, PoolDropReason][];
  pieceIds: number[];
  /** Kept-slot (mode "current") pieces riding along in every build. */
  fixedPieceIds: number[];
};
/** One counted axis of a beaten-piece verdict: both sides' EFFECTIVE totals
 *  (percent rolls resolved on this champion) — the why behind `beatenBy`. */
export type VerdictAxis = { stat: number; own: number; dominator: number };
/** One pool piece's dominance verdict: `beatenBy` null = worth searching,
 *  otherwise the id of a piece at least as good on every axis the run
 *  measures (chains resolved, so it names a piece the search still keeps);
 *  `axes` then lists those measured axes with both sides' totals. */
export type DominanceVerdict = {
  id: number;
  beatenBy: number | null;
  axes: VerdictAxis[] | null;
};
export type PoolPreview = {
  report: PoolReport;
  /** Null until the champion has an oracle capture. */
  reduction: SlotReduction[] | null;
  /** Per-piece verdicts — null exactly when `reduction` is. */
  verdicts: DominanceVerdict[] | null;
  combinations: number;
};
export type StatCeilings = {
  /** Per axis: best achievable (capped) total, null = infeasible/unknown. */
  values: (number | null)[];
  /** Best raw eHP an eHP-only run could reach (the pseudo-stat row). No
   *  damage ceiling — misleading without the crit context;
   *  the Results reference row is the honest comparison. */
  ehp: number | null;
  /** True = the eHP ghost hit its time budget and `ehp` is its best FOUND
   *  build — reachable at least this, not the proven ceiling ("≥"). */
  ehpLowerBound: boolean;
  /** False = superseded or preempted mid-scan — discard. */
  complete: boolean;
};

/** One book of a skill (Rust `combat::Book`): what it raises — the game's
 *  SkillBonusType name, which `skill-books.json` labels — and by how much
 *  (a fraction; a cooldown book counts turns). */
export type SkillBook = {
  type?: string | null;
  damage: boolean;
  value: number;
};

/** What one champion's skills do (Rust `damage::HeroEffects`). */
export type HeroEffects = {
  statuses: number[];
  others: string[];
  /** The stat her damage scales with more, an engine stat name: whichever
   *  of her own ATK, DEF and HP her formulas read most (a tie goes to ATK,
   *  then DEF); null when none reads any. */
  skillStat: string | null;
};

/** One skill-picker row (Rust `pool::SkillProfileRow`, flattening
 *  `combat::DamageProfile`): its formulas, the gear axes its damage owns,
 *  whether some contribution is missing (estimate = floor), and — when it
 *  can't be scored — why, as a marker. */
export type SkillDamageProfile = {
  /** 0-based position among its FORM's skills OF ITS OWN KIND: actives
   *  number A1, A2, … and passives P1, P2, …, each sequence counting on its
   *  own so a passive never shifts an A-number. */
  kitIndex: number;
  /** Metamorph form (1 = base kit; 2 = the transformed kit — Mythicals).
   *  The picker lists BOTH forms, so this is not always the form on screen:
   *  picking the other form's skill flips the form toggle with it. */
  form: number;
  /** False = a passive. Listed so the kit reads whole, never selectable —
   *  it is not a cast, so it has no damage to score. */
  active: boolean;
  /** The skill's top level (its books plus one). */
  maxLevel: number;
  /** The level the profile was SCORED at — the top with the Scenario's
   *  "Max booked" on, else the level she has booked it to. */
  level: number;
  /** The level she has booked it to — its top when the roster row does
   *  not list the skill (then it scores at its top whatever the switch says). */
  booked: number;
  /** Its books in order (first = level 2) — the game's own level list. */
  books: SkillBook[];
  /** The rotation's reading of this skill (Rust `RotationCast`) — null for
   *  a passive. */
  rotation: RotationCast | null;
  /** The skill's own extra crit chance (Heartseeker 0.3); 0 = none. */
  critBonus?: number;
  skillId: number;
  name: string | null;
  /** Localized description (corpus placeholder entries arrive as-is — run
   *  them through `skillDescription` before showing). */
  description: string | null;
  /** Damage formula display strings, hit-count prefixed. */
  formulas: string[];
  /** Gear axes the expected damage depends on (crit axes always included);
   *  empty when not scoreable. */
  axes: number[];
  partial: boolean;
  /** Present (non-null closed form Rust-side) = scoreable. `cross` is the
   *  single bilinear product term (`q·t[a]·t[b]`) of the ATK×SPD-style
   *  skills — absent for plain linear formulas. */
  linear: { c0: number; coeff: number[]; cross?: { a: number; b: number; q: number } } | null;
  /** A `NOT_SCOREABLE_*` marker (shared/app-consts.json), never prose — the
   *  UI translates it. */
  reason: string | null;
  /** Tokens that block damage numbers (formulas) resp. leave effects
   *  situational (conditions) — the "not modeled" detail. */
  unresolvedFormula: string[];
  unresolvedCondition: string[];
};
/** One champion's best damaging skill against the roster-wide enemy
 *  (Rust `optimizer_roster_damage`). */
export type RosterDamageRow = {
  championId: number;
  /** Expected damage of her strongest damaging skill, on the gear she wears
   *  now, at her real crit chance. */
  damage: number;
  /** Which skill won — the strongest, not A1. */
  skillTypeId: number;
  /** Its kit position (0 = A1), for the label. */
  kitIndex: number;
  /** The probe could not resolve some contribution, so the number is a
   *  FLOOR — surfaces mark it rather than hiding the row. */
  partial: boolean;
};
/** The roster-wide damage sweep. `complete: false` = preempted by a newer
 *  request or a starting run, so `rows` is a partial roster — discard. */
export type RosterDamage = { rows: RosterDamageRow[]; complete: boolean };
/** The Gear screen's sell lens (Rust `optimizer_sell_candidates`). */
export type SellCandidates = {
  /** Champions whose stored run config judged the vault. */
  configs: number;
  /** Piece ids beaten under every lens that considered them. */
  candidates: number[];
  /** Piece ids a locked (target) build wants — never sell. */
  neverSell: number[];
};

/** A finished run's ghost-pass DIVISORS — each weighted stat's achievable
 *  maximum from the searched pool, plus eHP's and damage's.
 *
 *  The reference row's score is a fraction of what is reachable, and these
 *  are what it is a fraction OF. Kept on the run (and on the saved run) so
 *  the row can be re-scored when her gear moves, which is the one thing that
 *  invalidates it without invalidating the run (`api.optimizerScoreWorn`).
 *  Opaque to the frontend: handed back to Rust exactly as it arrived. */
export type Potentials = {
  stats: number[];
  ehp: number;
  damage: number;
};

export type OptimizerRunResult = {
  accountId: string;
  championId: number;
  /** Search wall-clock, measured Rust-side. */
  elapsedMs: number;
  outcome: SolverOutcome;
  pool: PoolReport;
  /** Expected damage of the CURRENTLY equipped gear (damage runs only). */
  currentDamage: number | null;
  /** Score of the currently equipped gear, on the same scale as every build's
   *  — the reference row's Score cell. */
  currentScore: number;
  /** The worn sets' damage-taken cut and shield share [cut, shield] — what
   *  the reference row's eHP adds to her sheet. Absent on older results. */
  currentSetAxes?: [number, number];
  /** The run's ghost-pass divisors, kept so the reference row can be
   *  RE-SCORED when her gear moves (`api.optimizerScoreWorn`). */
  potentials: Potentials;
  /** What the search was computed from, as a digest — null without a stat
   *  capture. Compared later with `api.optimizerInputDigest`. */
  inputDigest: string | null;
};
/** Reattach surface: what the optimizer is doing right now (the search lives
 *  on a native thread and survives UI reloads). */
export type OptimizerStatus = {
  running: boolean;
  accountId: string | null;
  championId: number | null;
  startedMs: number | null;
  evaluated: number;
  checked: number;
  best: number;
  covered: number;
  /** Which walk the run is in (null before the first report). */
  phase: SearchPhase | null;
  /** Soft pause is up — the search thread is parked. */
  paused: boolean;
  /** Last finished run, kept until the next one starts. */
  result: OptimizerRunResult | null;
};
/** Interim best-so-far builds, emitted every ~5 s while a run is active. */
export type OptimizerTop = {
  accountId: string;
  championId: number;
  evaluated: number;
  checked: number;
  builds: SolverBuild[];
  /** Damage of the currently equipped gear (damage runs only) — the Results
   *  reference row, already available while the search is still going. */
  currentDamage: number | null;
  /** Score of the currently equipped gear (same scale as the builds'). */
  currentScore: number;
  /** Same as `OptimizerRunResult.currentSetAxes`. */
  currentSetAxes?: [number, number];
  /** The run's divisors — same as the finished run's, so a mid-run equip
   *  can re-score the reference row too. Absent in mock fixtures. */
  potentials?: Potentials;
  /** The tie tolerance the search RANKS with (fraction of best, 0 = none) —
   *  so the interim table can order a stack's done + live builds the way
   *  the finished table will (`rankBuilds`). Absent (mock fixtures) reads
   *  as 0. */
  tieTolerance?: number;
};

// --------------------------------- commands ---------------------------------

/** `String.fromCharCode(...bytes)` spreads one argument per byte, so a whole
 *  export blows the call-stack limit. Feed it in slices well under that. */
const B64_CHUNK_BYTES = 0x8000;

/** Bytes → base64, the encoding `save_export` takes. */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += B64_CHUNK_BYTES)
    bin += String.fromCharCode(...bytes.subarray(i, i + B64_CHUNK_BYTES));
  return btoa(bin);
}

/** UTF-8 text → base64. */
const base64Utf8 = (text: string): string => bytesToBase64(new TextEncoder().encode(text));

/** A user-supplied name (a preset's, a fight's, a picture's) made safe to
 *  put in a filename: its words stay, spaces and accents included, and only
 *  what a file name cannot hold — path separators, the characters Windows
 *  forbids, control characters — collapses to one underscore. Trimmed, since
 *  Windows drops a trailing space or dot. One rule, so every export names its
 *  file the same way. */
export function exportFileSlug(name: string): string {
  return name
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, "_")
    .replace(/[\s.]+$/, "")
    .trim();
}

/** What the agent endpoint is doing (Rust `AgentStatus`). */
export type AgentStatus = {
  listening: boolean;
  port: number;
  /** Why it is not listening when it should be — null otherwise. */
  error: UiMsg | null;
  chatOpen: boolean;
  /** The model the chat window holds, null when none is loaded. */
  model: string | null;
};

/** One saved chat, as the chat window stores it (frontend-shaped; the
 *  backend keeps the file and reads none of it — see `chat/store.ts`). */
export type ChatDoc = { id: string } & Record<string, unknown>;

/** `api.keyLegState` reads still being answered, by their question. */
const keyLegReads = new Map<string, Promise<KeyState>>();

/** The page-owned families as last read or saved, per `account|family`.
 *  The arena log runs to tens of MB, and a page visit read it whole — a
 *  second or more of IPC and parsing that held every click behind it. This
 *  window is the families' ONLY writer (the chat window and MCP reach them
 *  through it), so the copy here is the store's; a restore or a forgotten
 *  account rewrites the store underneath and clears it. */
const familyCache = new Map<string, Promise<unknown>>();
/** The last save of each family still on its way. The command is async (off
 *  the main thread), so two saves in flight at once could land in either
 *  order and leave the store holding the older one: each waits for the one
 *  before. */
const familySaves = new Map<string, Promise<void>>();

/** One write of a family, after the ones before it: `value` is this
 *  window's copy at once; the store gets `patch` where there is one, else
 *  the whole document. */
function queueFamilyWrite(
  accountId: string,
  family: OwnFamily,
  value: unknown,
  patch: FamilyPatch | null,
): Promise<void> {
  const key = `${accountId}|${family}`;
  const held = Promise.resolve(value);
  familyCache.set(key, held);
  const save = (familySaves.get(key) ?? Promise.resolve())
    // A patch was made on the document the write before it left: where that
    // write failed, the store holds another one, so this write goes whole.
    .then(
      () => patch,
      () => null,
    )
    .then((p) =>
      p
        ? invoke<void>("store_patch_family", { accountId, family, patch: p })
        : invoke<void>("store_save_family", { accountId, family, value }),
    );
  familySaves.set(key, save);
  // A failed save is not the store's copy: the next read asks the store.
  save.catch(() => familyCache.get(key) === held && familyCache.delete(key));
  return save;
}

/** One "files of this kind" line in a native picker. */
export interface FileFilter {
  name: string;
  extensions: string[];
}

/** One inbox item that gives energy: a pack, or a flask (the account's energy
 *  cap). `tillMs` null: the date it runs out did not read. */
export interface EnergyItem {
  id: number;
  energy: number;
  flask: boolean;
  tillMs: number | null;
}

/** A newer version of the app and its release notes (`updates.rs`). */
export type UpdateInfo = { version: string; notes: string };

/** The first start's question about the old app's data (`takeOver.tsx`). */
export type TakeOverState = {
  /** Old data waits for an answer. */
  offered: boolean;
  /** There is old data, answered or not. */
  available: boolean;
  /** The copy's progress, 0 to 100; null while none runs. */
  percent: number | null;
};

export const api = {
  // ── Agent access (src-tauri/src/agent.rs) ─────────────────────────────
  /** One OpenAI-shaped chat request through Rust, to the API the config
   *  names (`agent.api_url`) with its key — the chat's API brain. */
  llmRequest: (body: unknown) => invoke<unknown>("llm_request", { body }),
  /** A PNG of the game's window, base64 — brings the window forward. */
  gameScreenshot: () => invoke<string>("game_screenshot"),
  // ── Champion models (src-tauri/src/model3d.rs) ────────────────────────
  /** One form (0 or 1) of a champion type, off the game's own files: the
   *  bytes `readPack` (plaCast/viewer/pack.ts) reads. */
  championModel: (typeId: number, form: number) =>
    invoke<ArrayBuffer>("champion_model", { typeId, form }),
  /** The scene the game shows a champion type in, the same way. */
  championScene: (typeId: number, scene: string | null = null) =>
    invoke<ArrayBuffer>("champion_scene", { typeId, scene }),
  /** A webview's answer to a ticketed agent call (`AGENT_CALL_EVENT` /
   *  `AGENT_CHAT_EVENT`). One of `result` or `error`. */
  agentReply: (id: number, result: unknown, error: string | null) =>
    invoke<void>("agent_reply", { id, result: error == null ? result : null, error }),
  /** One streamed chunk of a chat answer, before the closing `agentReply`. */
  agentReplyChunk: (id: number, chunk: unknown) => invoke<void>("agent_reply_chunk", { id, chunk }),
  /** Asks the AGENT'S client a question mid-call (MCP elicitation). Rejects
   *  when that client cannot be asked — the caller then asks in the app. */
  agentElicit: (id: number, message: string, schema: unknown) =>
    invoke<{ action: "accept" | "decline" | "cancel"; content?: Record<string, unknown> }>(
      "agent_elicit",
      { id, message, schema },
    ),
  /** The chat window driving the app through the same door an MCP client
   *  uses: `tools/list` or `tools/call`, answered by the main window. */
  agentCall: (method: string, params: unknown) => invoke<unknown>("agent_call", { method, params }),
  /** The chat window naming the model it holds — what `/v1/models` lists. */
  agentSetModel: (model: string | null) => invoke<void>("agent_set_model", { model }),
  agentStatus: () => invoke<AgentStatus>("agent_status"),
  /** The bearer token — made on first ask, replaced on `regenerate`. */
  agentToken: (regenerate = false) => invoke<string>("agent_token", { regenerate }),
  /** A raw `/inspect` read by game path. Refused unless Settings allows it. */
  bridgeInspect: (path: string) => invoke<unknown>("bridge_inspect", { path }),
  /** Opens the chat window, or brings it forward. */
  chatOpen: () => invoke<void>("chat_open"),
  chatList: () => invoke<ChatDoc[]>("chat_list"),
  chatSave: (id: string, doc: ChatDoc) => invoke<void>("chat_save", { id, doc }),
  chatDelete: (id: string) => invoke<void>("chat_delete", { id }),
  /** The search-tree window (`src/searchTree/`), on `fight`'s trees where
   *  one is named. */
  searchTreeOpen: (fight?: string) => invoke<void>("search_tree_open", { fight: fight ?? null }),
  /** The pace graph's own window (`src/paceWindow/`), or the open one to the front. */
  paceOpen: () => invoke<void>("pace_open"),
  /** Adds a tree to the fight being fought (`search_tree.rs`). It travels as
   *  text: a tree nests deeper than the IPC layer's JSON limit allows a value. */
  searchTreeSave: (doc: { at: number }) =>
    invoke<void>("search_tree_save", { at: doc.at, doc: JSON.stringify(doc) }),
  /** Every fight with search trees, the newest first. */
  searchTreeFights: () => invoke<FightDigest[]>("search_tree_fights"),
  /** One fight's trees by name, the newest first. */
  searchTreeList: (fight: string) => invoke<string[]>("search_tree_list", { fight }),
  searchTreeRead: (fight: string, name: string) =>
    invoke<string>("search_tree_read", { fight, name }).then((t) => JSON.parse(t) as unknown),
  chatNewId: () => invoke<string>("chat_new_id"),

  bridgeHealth: () => invoke<BridgeHealth>("bridge_health"),
  /** Startup check: installs or updates the game bridge when this build
   *  carries a newer one, and leaves a sibling clone's newer bundle alone. */
  bridgeCheck: () => invoke<BridgeCheck>("bridge_check"),
  /** Installs the pending bridge update, STOPPING THE GAME to do it. Only
   *  called after the user answers the question a `deferred` check raised. */
  bridgeInstall: () => invoke<BridgeCheck>("bridge_install"),
  /** Every running game, with the account logged into it. */
  gamesOpen: () => invoke<OpenGame[]>("games_open"),
  /** The accounts whose games are open; asks no game. */
  accountsInGame: () => invoke<AccountInGame[]>("accounts_in_game"),
  /** Shows the game `account` is in: here, or in the window that has it. A
   *  window that plays, or is `changing` its game, keeps it and the account
   *  gets its own window. */
  accountShow: (account: string, changing: boolean) =>
    invoke<ShownIn>("account_show", { account, changing }),
  /** Opens the game `account` is in in a window of its own. */
  accountWindowOpen: (account: string) => invoke<ShownIn>("account_window_open", { account }),
  /** Starts an account's game beside the ones that run, or without one a game
   *  for whichever account the user picks in Plarium Play. Tells its steps by
   *  `ACCOUNT_START_EVENT`; null when the user gave it up. */
  accountStart: (account: string | null) =>
    invoke<AccountStarted | null>("account_start", { account }),
  accountStartCancel: () => invoke<void>("account_start_cancel"),
  /** This window plays or searches, or does not any more. */
  windowBusy: (on: boolean) => invoke<void>("window_busy", { on }),
  otherWindowsBusy: () => invoke<boolean>("other_windows_busy"),
  /** Starts `account`'s game, never adopting another account's; without one,
   *  any game will do. */
  gameLaunch: (account: string | null = null) => invoke<LaunchOutcome>("game_launch", { account }),
  /** WRITE PATH — closes the game and starts it again with the bridge: Stop
   *  at the Demon Lord, the one way its key survives a battle. Answers the
   *  game's "unfinished battle" question with No. */
  gameRestart: () => invoke<LaunchOutcome>("game_restart"),
  /** Shuts the PC down now (a routine's or a farm's last answer, `shutdownOn`).
   *  `forceIfLocked`: refused because Windows is locked, it closes every
   *  program unasked and shuts down all the same. */
  shutdownPc: (forceIfLocked: boolean) => invoke<void>("shutdown_pc", { forceIfLocked }),
  /** Injects the bridge into an already-running game (no restart). */
  gameAttach: (account: string | null = null) => invoke<LaunchOutcome>("game_attach", { account }),
  /** The add-ons on this PC (`src-tauri/src/modules.rs`). */
  moduleFiles: () =>
    invoke<{ name: string; version: string; code: string | null }[]>("module_files"),
  isDevBuild: () => invoke<boolean>("is_dev_build"),
  /** The newer version of the app there is, or null (`updates.rs`). */
  updateCheck: () => invoke<UpdateInfo | null>("update_check"),
  /** Fetches its installer and checks the signature; `UPDATE_PROGRESS_EVENT`
   *  says how far it is. */
  updateDownload: () => invoke<void>("update_download"),
  /** WRITE PATH — closes the app, installs the fetched version and starts it. */
  updateInstall: () => invoke<void>("update_install"),
  /** Which pictures the game installed on this PC holds: kind → name → the
   *  folder its address starts with (`pictures.rs`). */
  gamePictures: () => invoke<{ kinds: Record<string, Record<string, string>> }>("game_pictures"),
  /** Whether the app's data from under its old name is here (`takeover.rs`). */
  takeOverState: () => invoke<TakeOverState>("take_over_state"),
  /** WRITE PATH — copies the old app's data, then restarts the app on it. */
  takeOverStart: (removeOld: boolean) => invoke<void>("take_over_start", { removeOld }),
  /** "Start fresh": the old app stays, and the question is not asked again. */
  takeOverDecline: () => invoke<void>("take_over_decline"),
  /** The app is up on the data it took over: the old app may go now. */
  takeOverFinish: () => invoke<void>("take_over_finish"),
  /** The running build's version — Cargo.toml is the one place it lives. */
  appVersion: () => invoke<string>("app_version"),
  /** Cores this machine has — the optimizer CPU setting's ceiling. */
  cpuCores: () => invoke<number>("cpu_cores"),
  /** What that setting's "Auto" resolves to here: every core but one. Asked
   *  rather than derived from `cpuCores`, so the rule has one definition
   *  (Rust's `appconfig::auto_cores`) instead of two that can part. */
  cpuCoresAuto: () => invoke<number>("cpu_cores_auto"),
  accountView: () => invoke<AccountView>("account_view"),
  resourceSnapshot: () => invoke<ResourceMap>("resource_snapshot"),
  /** The account's resources keyed by the GAME'S resource ids (a crypt's
   *  keys are `cryptKey(region)`): one bridge read. */
  resourceIds: () => invoke<ResourceMap>("resource_ids"),
  /** Home's board, read from the game now — and kept under the account it
   *  came from, so the next start shows it before the game connects. */
  accountBoard: () => invoke<AccountBoard>("account_board"),
  /** The board as last read for an account, or null when it never was. */
  storedAccountBoard: (accountId: string) =>
    invoke<AccountBoard | null>("stored_account_board", { accountId }),
  /** The Summons page's document for an account (an empty one when the app
   *  never saw it summon). */
  summons: (accountId: string) => invoke<SummonsDoc>("summons", { accountId }),
  /** Sets one Mercy count by hand: summons made while the app was closed. */
  summonsSetCount: (accountId: string, kind: string, rarity: string, count: number) =>
    invoke<SummonsDoc>("summons_set_count", { accountId, kind, rarity, count }),
  /** The souls the last sync read for an account — empty when none were. */
  storedSouls: (accountId: string) => invoke<SoulRow[]>("stored_souls", { accountId }),
  /** GAME — opens the Altar of Souls on its Soul Collection and ticks one
   *  more copy of a soul, or with `ticked: false` unticks one; every other
   *  tick stays. Nothing is sold. */
  selectSoulInGame: (soulId: number, ticked: boolean) =>
    invoke<void>("select_soul_in_game", { soulId, ticked }),
  /** GAME — opens the Altar of Souls on its Soul Collection and ticks exactly
   *  `count` copies of each soul named (0 unticks them); a soul not named keeps
   *  its ticks. Nothing is sold. */
  setSoulsTickedInGame: (targets: { id: number; count: number }[]) =>
    invoke<void>("set_souls_ticked_in_game", { targets }),
  /** GAME — opens the Altar of Souls on its Awaken tab and selects one
   *  champion (her roster id) there. Nothing is awakened. */
  selectChampToAwakenInGame: (heroId: number) =>
    invoke<void>("select_champ_to_awaken_in_game", { heroId }),
  /** READ — the souls the game's Soul Collection holds ticked now (soul
   *  type id and how many); none while its Altar of Souls is closed. */
  soulsTickedInGame: () => invoke<{ id: number; count: number }[]>("souls_ticked_in_game"),
  /** READ — the account's relics (with their gem slots), gems, Basalt per
   *  rank and Starstones, from the game now. */
  relicInventory: () => invoke<RelicInventory>("relic_inventory"),
  /** GAME — levels a relic up to `toLevel` (Starstones only, never fails).
   *  Refused before anything is sent when the game would refuse it. */
  relicLevelUp: (relicId: number, toLevel: number) =>
    invoke<RelicChange>("relic_level_up", { relicId, toLevel }),
  /** GAME — ranks a relic up with relics of its rank (`materialIds`, used
   *  up) and `basalt` Basalt of its rank: exactly its rank's count together.
   *  A food relic holding gems is refused unless `loseGems` — they go with it. */
  relicRankUp: (relicId: number, materialIds: number[], basalt: number, loseGems: boolean) =>
    invoke<RelicChange>("relic_rank_up", { relicId, materialIds, basalt, loseGems }),
  /** GAME — ranks a champion at her rank's top level up by one, using up
   *  `job.materials` (champions of her rank) and `job.chickens` of her rank.
   *  A material outside `allowed` — the list a run's confirm dialog showed —
   *  is refused, as is anything the game would refuse; nothing is sent then. */
  championRankUp: (account: string, job: RankUpJob, allowed: number[]) =>
    invoke<void>("champion_rank_up", {
      account,
      job: {
        heroId: job.heroId,
        toGrade: job.toGrade,
        materials: job.materials,
        chickens: job.chickens,
      },
      allowed,
    }),
  /** GAME — levels a champion up with `job.count` brews of `job.affinity`
   *  (the game's word: Magic, Force, Spirit, Void); affinity null uses XP
   *  Barrels, which fill her to her rank's top level. Refused, nothing sent,
   *  when she is at her rank's top level, when fewer would reach it (a brew
   *  would be lost whole) or when fewer are held. */
  championBrew: (account: string, job: BrewJob) =>
    invoke<void>("champion_brew", {
      account,
      job: { heroId: job.heroId, affinity: job.affinity, count: job.count },
    }),
  /** READ — the ascension steps of these champion types, by base type id:
   *  step `a` is what going from ascension `a` to `a + 1` costs (the game's
   *  resource id → amount). Her top ascension is the number of steps. */
  ascendCosts: (typeIds: number[]) =>
    invoke<Record<number, Record<string, number>[]>>("ascend_costs", { typeIds }),
  /** GAME — ascends a champion one step, to `to` (her next ascension), with
   *  the potions her type asks for. Refused, nothing sent, when her rank does
   *  not allow it, when the potions are short or when the app cannot send it
   *  yet. Cannot be undone. */
  championAscend: (account: string, heroId: number, to: number) =>
    invoke<void>("champion_ascend", { account, job: { heroId, to } }),
  /** GAME — levels a champion up by using up `job.food`. Champions outside
   *  `allowed` are refused, as is anything the game would refuse and food
   *  whose XP would be lost whole; nothing is sent then. */
  championFeed: (account: string, job: FeedJob, allowed: number[]) =>
    invoke<void>("champion_feed", {
      account,
      job: { heroId: job.heroId, food: job.food },
      allowed,
    }),
  /** GAME — opens the game's relic storage on the relics or gems tab in
   *  sell mode and ticks (or unticks) `ids`; other ticks stay. Answers what
   *  is ticked afterwards. Nothing is sold: the player presses Sell there. */
  relicTickForSale: (kind: RelicStorageKind, ids: number[], ticked: boolean) =>
    invoke<TickedNow>("relic_tick_for_sale", { kind, ids, ticked }),
  /** READ — what the game's relic storage holds ticked for sale now, and
   *  on which tab; null while the champion screen is closed. */
  relicTickedForSale: () => invoke<TickedNow | null>("relic_ticked_for_sale"),
  /** GAME — leaves the relic storage's sell mode; its ticks go with it. */
  relicLeaveSellMode: () => invoke<void>("relic_leave_sell_mode"),
  /** GAME — shows relic or gemstone `id` in the game's relic storage (out
   *  of sell mode; its ticks go). Changes nothing on the account. */
  relicShowInGame: (kind: RelicStorageKind, id: number) =>
    invoke<void>("relic_show_in_game", { kind, id }),
  /** The Relics page's saved document for an account — rules, plans and
   *  what a Grow run may use (`relicPlan.ts` owns its shape and loader). */
  storeRelicPlan: (accountId: string) => invoke<unknown>("store_relic_plan", { accountId }),
  storeSaveRelicPlan: (accountId: string, plan: unknown) =>
    invoke<void>("store_save_relic_plan", { accountId, plan }),
  verifyGameTruth: () => invoke<TruthCheck[]>("verify_game_truth"),
  dailyCollect: () => invoke<TaskReport[]>("daily_collect"),

  getConfig: () => invoke<AppConfig>("get_config"),
  /** Factory defaults for the Settings screen's Reset — straight from the
   *  Rust `Config::default()`, so defaults are never restated in the UI. */
  defaultConfig: () => invoke<AppConfig>("default_config"),
  saveConfig: (config: AppConfig) => invoke("save_config", { config }),

  /** What a file dropped on the window is, read from its envelope alone —
   *  the body is never parsed here. Never throws on an unrecognised file:
   *  that answer comes back as `kind: null` plus a `detail` to show. */
  identifyDrop: (path: string) => invoke<DroppedFile>("identify", { path }),

  /** The native picker: a folder (`directory`) or one existing file.
   *  `defaultPath` is a folder to open in, or a file to open beside and name.
   *  Null when the user cancels. */
  pickPath: (o: { directory?: boolean; defaultPath?: string; filters?: FileFilter[] }) =>
    invoke<string | null>("pick_path", {
      directory: o.directory ?? false,
      defaultPath: o.defaultPath ?? null,
      filters: o.filters ?? [],
    }),
  /** The native "save as" picker; null when the user cancels. */
  pickSavePath: (o: { defaultPath?: string; filters?: FileFilter[] }) =>
    invoke<string | null>("pick_save_path", {
      defaultPath: o.defaultPath ?? null,
      filters: o.filters ?? [],
    }),

  // Sharing one team — between two accounts, or between two people.
  /** Writes one team to `path`, enveloped. `team` must already be stripped
   *  of what only means something on this account (`portableTeam`). */
  teamExport: (path: string, name: string, team: unknown) =>
    invoke<void>("team_export", { path, name, team }),
  /** Reads an exported team back. Rejects a file of another kind, and one
   *  written by a newer build, with a sentence rather than a parse error.
   *  `accountId`: the account it lands in — its roster reads the hero ids an
   *  old file named champions by. */
  teamImport: (path: string, accountId: string) =>
    invoke<TeamFile>("team_import", { path, accountId }),

  // Backup & sync — carrying the user's own work between two PCs.
  /** The shared folder's state, for the Settings card. */
  profileStatus: () => invoke<ProfileStatus>("profile_status"),
  /** Writes the sync copy, and a backup when one is earned. Resolves false
   *  when the backup was skipped (nothing changed, or within the cooldown);
   *  `force` writes one regardless — the "Back up now" button. */
  profileBackup: (force = false) => invoke<boolean>("profile_backup", { force }),
  /** The bundle waiting in the shared folder when it is another machine's and
   *  newer than ours — null when there is nothing to offer. */
  profileIncoming: () => invoke<ProfileStatus | null>("profile_incoming"),
  /** Restores the shared copy, or any file the user picks. A safety snapshot
   *  of the current state is always written first. */
  profileRestore: (path?: string, applyConfig = true) =>
    invoke<RestoreReport>("profile_restore", { path: path ?? null, applyConfig }).finally(() =>
      familyCache.clear(),
    ),
  /** Restorable backups, newest first. */
  profileBackups: () => invoke<BackupEntry[]>("profile_backups"),
  /** How much sits in the current work folder — what the move prompt counts
   *  before asking. */
  profileFolderSize: (of?: string) => invoke<FolderSize>("profile_folder_size", { of: of ?? null }),
  /** Moves everything from `from` into the folder now configured: copy,
   *  verify, then delete. Called after the new folder is saved. */
  profileMoveFolder: (from: string) => invoke<MoveReport>("profile_move_folder", { from }),
  /** Re-points the fight archive after the keep-fights switch changed, and
   *  answers where it now writes. */
  profileApplyFightSetting: () => invoke<string>("profile_apply_fight_setting"),
  /** Deletes every archived fight in the work folder — the "yes, delete them"
   *  arm of switching fights off. Answers how many went. */
  profileDropFights: () => invoke<number>("profile_drop_fights"),
  /** Where the two install paths land for the values PASSED (the unsaved
   *  draft), so Settings can check a field as it is typed. Empty = ask what
   *  auto-detection finds. */
  pathStatus: (gameDir: string, launcherExe: string) =>
    invoke<PathReport>("path_status", { gameDir, launcherExe }),

  /** An arena's enemy list as the game shows it. Opens the screen; spends nothing. */
  arenaBoard: (kind: ArenaKind) => invoke<ArenaBoard>("arena_board", { kind }),
  /** WRITE (navigation) — opens the arena's screen in the game unless it is
   *  up already. Only on the player's own press; spends nothing. */
  arenaOpen: (kind: ArenaKind) => invoke<void>("arena_open", { kind }),
  /** READ — whether the arena's enemy list is on the game's screen now.
   *  Opens nothing. */
  arenaShown: (kind: ArenaKind) => invoke<boolean>("arena_shown", { kind }),
  /** READ — the enemy list as `arenaBoard` reads it, only while the player
   *  has that screen open in the game; null while it is not. Opens nothing. */
  arenaBoardShown: (kind: ArenaKind) => invoke<ArenaBoard | null>("arena_board_shown", { kind }),
  /** When an arena's list last changed and when its free one comes back,
   *  off the model — opens no screen. Null when it will not read. */
  arenaFreeRefresh: (kind: ArenaKind) => invoke<FreeRefresh | null>("arena_free_refresh", { kind }),
  /** A NEW enemy list: free while the free one is ready, else it SPENDS the
   *  gem price at once (the game asks nothing) — refused above `maxGems`. */
  arenaRefresh: (kind: ArenaKind, maxGems: number) =>
    invoke<{ free: boolean; gems: number }>("arena_refresh", { kind, maxGems }),
  /** Refills the tokens while none is left: a held refill first, else one
   *  bought for at most `maxGems` (0 = held refills only). A held refill that
   *  runs out later than `heldWithinMinutes` is kept (null = use any). */
  arenaRefill: (kind: ArenaKind, maxGems: number, heldWithinMinutes: number | null) =>
    invoke<RefillOutcome>("arena_refill", { kind, maxGems, heldWithinMinutes }),
  /** Opens the champion picker against one enemy (by account id). Free. */
  arenaOpenEnemy: (kind: ArenaKind, userId: number) =>
    invoke<void>("arena_open_enemy", { kind, userId }),
  /** The game's saved PvP teams, in the game's order. */
  arenaSavedTeams: () => invoke<SavedTeam[]>("arena_saved_teams"),
  /** The game's saved teams a key leg's picker lists — each place has its own
   *  group (the Demon Lord's is not the arenas'). A read. */
  keyLegSavedTeams: (leg: SavedTeamLeg) => invoke<SavedTeam[]>("key_leg_saved_teams", { leg }),
  /** The game's own log of battles started AGAINST our defence (the last
   *  ~10–14 of either side, rolling), and our defence now. A read. */
  arenaDefenceLog: (kind: ArenaKind) =>
    invoke<{ rows: DefenceRow[]; defence: number[][] }>("arena_defence_log", { kind }),
  /** Loads saved teams onto the open arena picker with their skill
   *  instructions; answers the squad it then holds. */
  arenaSelectTeams: (kind: ArenaKind, ids: number[]) =>
    invoke<number[]>("arena_select_teams", { kind, ids }),
  /** Fields our own champions on the open arena picker, in order (an app
   *  team; Tag Team battle 1's four first); answers the squad it then holds. */
  arenaSelectHeroes: (kind: ArenaKind, heroIds: number[]) =>
    invoke<number[]>("arena_select_heroes", { kind, heroIds }),
  /** Waits up to `waitMs` for the result, reads it and leaves the result
   *  screens for the enemy list; null when none came up. */
  arenaFinish: (kind: ArenaKind, waitMs: number) =>
    invoke<ArenaResult | null>("arena_finish", { kind, waitMs }),
  /** Live Arena as its screen shows it: open or not, the countdown, tokens,
   *  the quests. Opens the screen; spends nothing. */
  liveArenaState: () => invoke<LiveArenaState>("live_arena_state"),
  /** Collects every Live Arena quest reward that is ready, and with `season`
   *  the season's milestone rewards and chest; the number collected. */
  liveArenaClaim: (season: boolean) => invoke<number>("live_arena_claim", { season }),
  /** Refills Live Arena tokens while none is left — `arenaRefill`'s rules. */
  liveArenaRefill: (maxGems: number, heldWithinMinutes: number | null) =>
    invoke<RefillOutcome>("live_arena_refill", { maxGems, heldWithinMinutes }),
  /** The day's Fortress Key refill on `region`'s Iron Twins screen (the
   *  corpus region key) — SPENDS GEMS, at most `maxGems`; refused while a
   *  key is left. */
  ironTwinsRefill: (region: string, maxGems: number) =>
    invoke<RefillOutcome>("iron_twins_refill", { region, maxGems }),
  /** Searches for an opponent — SPENDS A TOKEN — and waits up to `waitMs`
   *  for the draft; `noTokens` when there was none to spend. Where the game
   *  asks for the Win Streak sign-up first, `signUp` takes it (one ticket);
   *  off, `signUpNeeded`. `signUpFailed`: it still asked after signing up. */
  liveArenaFind: (waitMs: number, signUp: boolean) =>
    invoke<"draft" | "noOpponent" | "notOpen" | "noTokens" | "signUpNeeded" | "signUpFailed">(
      "live_arena_find",
      { waitMs, signUp },
    ),
  /** Calls off a search under way: the waiting `liveArenaFind` then answers
   *  `noOpponent` — or `draft`, when the game matched one first. False when
   *  no search was up. */
  liveArenaCancelSearch: () => invoke<boolean>("live_arena_cancel_search"),
  /** Plays the open draft to its end from the plan (hero ids to pick and to
   *  lead, in order; type ids to ban). */
  liveArenaDraft: (plan: LiveDraftPlan, limitMs: number) =>
    invoke<LiveDraftOutcome>("live_arena_draft", { plan, limitMs }),
  /** Hands the draft to the player (a draft under way answers none of our
   *  turns while on), or back to the plan. */
  liveArenaHold: (on: boolean) => invoke<void>("live_arena_hold", { on }),
  /** One look at the battle, up to `lookMs` (Auto kept on unless `auto` is
   *  false); its result once shown, and the result screen closed. Null while
   *  it still runs. */
  liveArenaFinish: (lookMs: number, auto = true) =>
    invoke<LiveResult | null>("live_arena_finish", {
      lookMs,
      auto,
    }),
  /** A store family a page owns (routines, the arena log); null if never written. */
  storeLoadFamily: (accountId: string, family: OwnFamily): Promise<unknown> => {
    const key = `${accountId}|${family}`;
    const hit = familyCache.get(key);
    if (hit) return hit;
    const read = invoke<unknown>("store_load_family", { accountId, family });
    familyCache.set(key, read);
    // A failed read is not kept: the next one asks the store again.
    read.catch(() => familyCache.get(key) === read && familyCache.delete(key));
    return read;
  },
  storeSaveFamily: (accountId: string, family: OwnFamily, value: unknown) =>
    queueFamilyWrite(accountId, family, value, null),
  /** `storeSaveFamily` sending only what changed (`patch`, made by
   *  `familyPatch`): the store applies it to its own copy. `value` is the
   *  whole document after it, for this window's copy. */
  storePatchFamily: (accountId: string, family: OwnFamily, patch: FamilyPatch, value: unknown) =>
    queueFamilyWrite(accountId, family, value, patch),
  /** Every change planned on stored data names its `account`: the backend
   *  refuses while the game plays another (`playing` in lib.rs), as piece and
   *  champion ids repeat between accounts. */
  executeSell: (account: string, ids: number[]) =>
    invoke<SellOutcome>("execute_sell", { account, ids }),
  /** What equipping would move, planned for EVERY champion in one bridge
   *  call — changes nothing. One call per member re-walked the whole account
   *  bridge-side (minutes of "Checking…" on a real batch). A member the
   *  roster can't gate comes back as an error row, not a failed batch.
   *  `gearBias`/`accBias`: net vault growth the caller's EARLIER chunks of
   *  the same logical batch leave behind, so the bridge's capacity census
   *  judges the whole batch, not each chunk alone. */
  previewEquipBatch: (targets: { heroId: number; ids: number[] }[], gearBias = 0, accBias = 0) =>
    invoke<EquipBatchPlan[]>("preview_equip_batch", { targets, gearBias, accBias }),
  /** Equips several champions in ONE bridge call: waves the vault can hold,
   *  each champion losing pieces cleared once per wave, one activate per
   *  member — far fewer game commands than member by member. One row per
   *  target, in order: her outcome, or why she got none. */
  executeEquipBatch: (account: string, targets: { heroId: number; ids: number[] }[]) =>
    invoke<EquipBatchPlan[]>("execute_equip_batch", { account, targets }),
  /** Equips the build in game. Only after a preview + explicit confirm. */
  executeEquip: (account: string, heroId: number, ids: number[]) =>
    invoke<EquipOutcome>("execute_equip", { account, heroId, ids }),
  /** Hangs the build on the champion's in-game fitting room so the game shows
   *  its own sheet for it. Moves no gear — the rack is a preview, and its
   *  Equip button stays the user's. Needs that champion open in game.
   *
   *  `worn` is what she already has on: those pieces are deliberately left OFF
   *  the rack, so each such slot stays clear and shows her own piece through
   *  it. The rack then holds exactly what the build would change. */
  tryFitting: (heroId: number, ids: number[], worn: number[]) =>
    invoke<FittingReport>("try_fitting", { heroId, ids, worn }),
  /** Makes the game's sell-mode ticks for one family equal `ids` — enters
   *  the champion screen, the tab and sell mode as needed, ticks and unticks
   *  to match. Sells nothing; the in-game Sell button stays the user's. */
  sellStage: (
    account: string,
    family: SellFamily,
    ids: number[],
    hints: Record<number, SellGroupHint>,
  ) => invoke<SellStageReport>("sell_stage", { account, family, ids, hints }),
  /** The game's Cancel: every tick off, nothing sold. */
  sellUnstage: () => invoke<void>("sell_unstage"),
  /** Read-only: is the game in sell mode, for which family, how many ticks. */
  sellStatus: () => invoke<SellStatus>("sell_status"),
  /** Brings the game to `family`'s sell screen without touching a tick and
   *  answers the ids ticked there — Mirror finding the player in sell mode
   *  with nothing selected here takes their own ticks over. */
  sellAdopt: (family: SellFamily) => invoke<number[]>("sell_adopt", { family }),
  /** Opens one piece's info panel in the game's gear panel — Mirror's app →
   *  game half outside sell mode. Refuses in sell mode, where the same
   *  click would tick the piece. */
  sellShow: (family: SellFamily, artifactId: number, hint: SellGroupHint) =>
    invoke<void>("sell_show", { family, artifactId, hint }),
  /** Whether the creator's gear feed is reachable (the app serves it from
   *  boot, so this reports rather than starts it). */
  sfcFeed: () => invoke<SfcFeed>("sfc_feed"),
  /** Keep/sell verdicts from the last sellfile SFC uploaded, re-evaluated
   *  against the gear of `accountId` — the account the Gear page SHOWS, so
   *  backend and screen judge the same vault. `null` when SFC has never
   *  uploaded, or when its sellfile is tagged for another account. */
  sfcVerdicts: (accountId: string | null) =>
    invoke<SfcVerdicts | null>("sfc_verdicts", { accountId }),
  /** The sellfile engine's improvement chance per piece id, in percent — the
   *  same library call as the verdicts with its opt-in flag on, which costs
   *  several times a verdict. Ask only while it is shown. `null` when the
   *  account has no sellfile (or no engine). */
  sfcImprovementChances: (accountId: string | null) =>
    invoke<Record<string, number> | null>("sfc_improvement_chances", { accountId }),
  /** The embedded SellfileCreator's frame URL, or null when it is missing (a
   *  dev tree whose submodule was never built). The asset protocol is scoped
   *  to exactly this one file (tauri.conf.json), so it is the only path it
   *  can serve.
   *
   *  The URL carries the creator's own LAUNCH parameters — the shape RSL
   *  Helper opens it with. `playerid`/`playerName` put it on the workspace
   *  of the account our feed is about to serve; without them it opens on
   *  whatever account it last had, and gear tagged for another account is
   *  dropped with a mismatch toast. `endpoint`
   *  switches its RSL Helper connection ON and hands it our port: SFC
   *  extracts the port, PERSISTS it and rebuilds the connection as
   *  `ws://localhost:<port>/` (only the port is taken — a non-localhost host
   *  would be ignored, and ours is localhost anyway). It once read the
   *  param's presence alone and dialled its own default 8080, which is what
   *  made entering the port by hand necessary; since SFC `8ac00a75` it does
   *  not. Always spell the port out — a portless `ws://localhost/` carries no
   *  port and leaves SFC's stored one untouched. `clientName` makes its UI
   *  name us rather than "RSL Helper", a different product the user may also
   *  be running. `simple` opens its streamlined view. The creator strips
   *  them from its address bar once read. */
  sfcFrameSrc: async (
    account: string | null,
  ): Promise<{ url: string | null; account: string | null }> => {
    const frame = await invoke<SfcFrame>("sfc_frame", { account });
    if (frame.path == null) return { url: null, account };
    const url = new URL(convertFileSrc(frame.path));
    if (frame.playerId) url.searchParams.set("playerid", frame.playerId);
    if (frame.playerName) url.searchParams.set("playerName", frame.playerName);
    url.searchParams.set("endpoint", frame.endpoint);
    if (frame.clientName) url.searchParams.set("clientName", frame.clientName);
    // Presence is what counts — SFC reads `?simple`, `?simple=1` and even a
    // bare `?simple=` alike, so an empty value is the honest spelling of a
    // flag. Absent entirely when off: `?simple=false` would still read as ON.
    if (frame.simple) url.searchParams.set("simple", "");
    return { url: url.toString(), account: account ?? frame.playerId };
  },

  /** Clears the creator's OWN stored data, so it starts as if freshly
   *  installed. Reaches into the frame over the webview's debugging protocol
   *  — see `src-tauri/src/sfc_reset.rs` for why nothing simpler works. Needs
   *  the creator's page to be OPEN (`framed: false` says it was not), and the
   *  frame must be remounted afterwards: the creator has already read what it
   *  is now missing. */
  sfcReset: () => invoke<SfcResetReport>("sfc_reset"),

  navigate: (target: string) => invoke("navigate", { target }),
  /** Whether a place can be played now, as the game answers it (its level,
   *  and a clan for the clan bosses); null where there is no gate to ask. */
  placeGate: (fight: FightPlace) => invoke<Gate | null>("place_gate", { fight }),
  /** The highest stage won (1-based; 0 none) on each ladder asked, for
   *  ladders won in order with lifetime results (campaign, dungeons). A
   *  read; null when the game does not answer. */
  stagesWon: (ladders: LadderAsk[]) => invoke<LadderBest[] | null>("stages_won", { ladders }),
  /** What a routine's key legs plan from — keys, today's clan boss damage,
   *  the highest stage won on each crypt ladder asked, the tower's floors,
   *  the crypts open today, the city's stages won. A read; `forestMap` also
   *  opens the Grim Forest map of that difficulty to read its slots. */
  keyLegState: (ladders: LadderAsk[], secret: number[], forestMap: string | null = null) => {
    // The same question asked while it is still being answered (a leg and
    // the Routine page both reading as a leg ends, a dev double mount)
    // shares the one answer: each read is dozens of bridge calls.
    const args = { ladders, secret, forestMap };
    const key = JSON.stringify(args);
    let read = keyLegReads.get(key);
    if (!read) {
      read = invoke<KeyState>("key_leg_state", args).finally(() => keyLegReads.delete(key));
      keyLegReads.set(key, read);
    }
    return read;
  },
  /** WRITE (a step spends energy) — taps one slot of `difficulty`'s Grim
   *  Forest map, as a player does: a fight opens its champion picker, an
   *  empty step, a chest or an altar is opened on the spot. */
  grimForestOpen: (difficulty: string, slot: number) =>
    invoke<UiMsg>("grim_forest_open", { difficulty, slot }),
  /** WRITE — claims the crypt key the day's Tag Team Arena quest gives, if it
   *  is complete and unclaimed. Answers how many quests were claimed, and
   *  whether the quest is still in progress (its battles not all played). */
  claimTagTeamKey: () => invoke<{ claimed: number; pending: boolean }>("claim_tag_team_key"),
  /** WRITE — claims the inbox's clan boss keys that run out first, if they
   *  run out within `withinHours` (null = any). Answers how many keys came;
   *  0 = none in the inbox qualifies. */
  claimInboxClanBossKeys: (withinHours: number | null) =>
    invoke<number>("claim_inbox_clan_boss_keys", { withinHours }),
  /** The energy the inbox holds, item by item. A read. */
  energyStock: () => invoke<EnergyItem[]>("energy_stock"),
  /** WRITE — claims one inbox item of energy. Answers how much came. */
  energyClaim: (id: number) => invoke<number>("energy_claim", { id }),
  /** WRITE — buys one flask of energy for at most `maxGems` gems. */
  energyBuy: (maxGems: number) =>
    invoke<{ energy: number; gems: number }>("energy_buy", { maxGems }),
  /** WRITE — collects every chest still waiting at a clan boss (an SSOT
   *  `clanBoss.bosses` key). Answers how many difficulties were collected;
   *  nothing waiting = 0 and no screen opens. */
  collectClanBossRewards: (boss: string) => invoke<number>("collect_clan_boss_rewards", { boss }),
  /** WRITE — starts a background run on the open champion picker with these
   *  champions: a Doom Tower `climb`, or a stage `repeat`ed as often as the
   *  keys allow, with the Super Raids box set to `superRaid`. It spends keys
   *  as the game plays. */
  /** `onDefeat`: the run goes on past a lost battle (null = the game's box
   *  as the player set it). `fortressKeys`: the run is on an Iron Twins
   *  keep, whose gem key-purchase box is unticked (no other place has it).
   *  Answers the squad the run plays with, by hero instance id. */
  backgroundStart: (
    kind: "climb" | "repeat",
    heroIds: number[],
    superRaid: boolean,
    onDefeat: boolean | null = null,
    fortressKeys = false,
  ) => invoke<number[]>("background_start", { kind, heroIds, superRaid, onDefeat, fortressKeys }),
  /** WRITE — stops a background run that is going, the no-loss way: the
   *  battle under way finishes and no more start. True when one was going. */
  backgroundStop: () => invoke<boolean>("background_stop"),
  /** WRITE (the picker only) — loads the game's saved teams onto the open
   *  champion picker the game's way, so their skill instructions come along.
   *  Answers the squad the picker then holds. */
  pickerSelectPresets: (ids: number[]) => invoke<number[]>("picker_select_presets", { ids }),
  /** WRITE (a screen) — sees an ended background run's results, which the
   *  game wants seen before any other start. True when there were any. */
  backgroundSeeResults: () => invoke<boolean>("background_see_results"),
  /** Whether a background run is going, with its battles and wins. A read. */
  backgroundState: () =>
    invoke<{ active: boolean; battles: number; victories: number; stageId: number }>(
      "background_state",
    ),
  /** Store only — counts `fights` battles the app played that no recording
   *  holds (a quick battle; a background run's go through `usageSettleRun`)
   *  as a use of these champions and the gear they wear: the Gear and
   *  Champions pages' "Last used". */
  usageRecordUnrecorded: (heroIds: number[], stageId: number | null, fights: number) =>
    invoke<void>("usage_record_unrecorded", { heroIds, stageId, fights }),
  /** Store only — counts the battles the background run the app started has
   *  played since the last count; ended, the run is done. */
  usageSettleRun: () => invoke<void>("usage_settle_run"),
  openDungeon: (region: string) => invoke("open_dungeon", { region }),
  /** Fields a team on the fight already open in game and starts it. */
  /** Each champion as (type id, name, the owned copy's hero id when known):
   *  the copy is what lets a team field the SAME champion twice. */
  /** With `size`, `champs` is a pool in rank order: the first `size` the
   *  picker lets in are fielded. */
  testBattle: (champs: [number, string, number | null][], switches: FightSwitches, size?: number) =>
    invoke<BattleTestReport>("test_battle", { champs, switches, size: size ?? null }),
  /** Fields a squad on the picker the user has open and LEAVES IT THERE —
   *  `testBattle` without the start, so the decision to fight stays theirs.
   *  `heroIds` comes back as the game says it stands, not as asked: a row a
   *  mode locks out refuses its pick without failing the call. */
  /** With `size`, `champs` is a pool in rank order: the first `size` the
   *  picker lets in go in, the rest are passed over. */
  pickerSelect: (champs: [number, string, number | null][], size?: number) =>
    invoke<BattleTestReport>("picker_select", { champs, size: size ?? null }),
  championsList: () => invoke<unknown>("champions_list"),

  battleState: () => invoke<BattleSnapshot>("battle_state"),
  /** Chimera trials off the boss; empty in every other mode. Kept out of
   *  `battleState` — 27+ extra reads the per-turn poll must not carry. */
  battleTrials: () => invoke<BattleTrial[]>("battle_trials"),
  /** The Chimera trials' wording by trial id, as the game's Trials panel
   *  shows it (the game's markup kept). Static: answers outside a fight. */
  trialTexts: (ids: number[]) => invoke<Record<string, string>>("trial_texts", { ids }),
  battleBonuses: (teamIndex: number, slot: number) =>
    invoke<Record<string, BonusContribution>>("battle_bonuses", { teamIndex, slot }),
  /** Pure computation over snapshot data (embedded skill corpus) — no bridge. */
  damageEstimates: (
    attacker: BattleUnit,
    targets: BattleUnit[],
    aliveAllies: number,
    deadAllies: number,
    aliveEnemies: number,
  ) =>
    invoke<SkillDamage[]>("damage_estimates", {
      attacker,
      targets,
      aliveAllies,
      deadAllies,
      aliveEnemies,
    }),
  /** THE GAME'S OWN ANSWER for the acting unit's kit against these targets:
   *  a shadow of the fight casts each and reads the engine's results. Same
   *  shape as `damageEstimates` with `exact`/`answer` set. Live fight only,
   *  and only for the unit whose turn it is. */
  shadowEstimates: (attacker: BattleUnit, targets: BattleUnit[], skillTypeIds?: number[]) =>
    invoke<SkillDamage[]>("shadow_estimates", {
      attacker,
      targets,
      skillTypeIds: skillTypeIds ?? null,
    }),
  /** `shadowEstimates` where the open play-ahead `session` stands — its
   *  acting unit of ours, a turn the live fight has not reached — so a plan
   *  played ahead decides on the numbers the live runner reads. The
   *  session is left where it stood. */
  shadowSessionEstimates: (
    session: number,
    attacker: BattleUnit,
    targets: BattleUnit[],
    skillTypeIds?: number[],
  ) =>
    invoke<SkillDamage[]>("shadow_session_estimates", {
      session,
      attacker,
      targets,
      skillTypeIds: skillTypeIds ?? null,
    }),
  /** Tries each of `picks` for the unit of ours that is up where the open
   *  play-ahead `session` stands: the move, then the game's AI for everyone
   *  to the battle's end (or `maxMoves`) while the move's share of
   *  `budgetMs` lasts — each played at least until a unit of ours is up —
   *  every move from the same point. The session is left where it stood.
   *  `ownTurns`: each try stops once the champion who moved has played that
   *  many turns of her own after it (BEST aiming for damage); absent = to
   *  the battle's end. `replies`: each move is also played against up to
   *  that many other answers of the first enemy up (`MoveOutcome.replies`),
   *  sharing the move's time. */
  shadowMoves: (
    session: number,
    picks: ShadowPick[],
    maxMoves: number,
    budgetMs: number,
    ownTurns: number | null = null,
    replies: number | null = null,
  ) =>
    invoke<MoveOutcome[]>("shadow_moves", {
      session,
      picks,
      maxMoves,
      budgetMs,
      ownTurns,
      replies,
    }),
  /** Stops the play-ahead in flight; the moves played so far still answer. */
  shadowStop: () => invoke<void>("shadow_stop"),
  /** Every decided battle of the archive with its boards — what the board
   *  model learns from (`src/boardModel.ts`). The first ask after an update
   *  reads older battles once and keeps their boards, so it can take a
   *  minute. */
  boardObservations: () => invoke<BoardObservation[]>("board_observations"),
  /** Opens a STEPPED shadow of the running fight (built from the live
   *  record, nothing played) — the one `shadowAdvance` plays on. With
   *  `kept`, a copy of the battle `shadowKeepSetup` kept, at its first turn,
   *  on the battle's own dice. Any shadow open before is closed —
   *  unless `ifIdle`, which is refused while anything else holds the shadow
   *  (an ask that must never overtake another: BEST searching ahead). Reads
   *  only; the shadow is the app's own copy. */
  shadowOpen: ({ kept = false, ifIdle = false }: { kept?: boolean; ifIdle?: boolean } = {}) =>
    invoke<ShadowStand>("shadow_open", {
      ...(kept && { kept }),
      ...(ifIdle && { ifIdle }),
    }),
  /** Keeps the running battle's setup: `shadowOpen({ kept: true })` then builds copies
   *  of it from its first turn, once it is closed. Answers its turn cap. */
  shadowKeepSetup: () => invoke<number>("shadow_keep_setup"),
  /** Plays the shadow `session` on: `pick` is the plan's word on the unit
   *  of ours that is up (null = the game's Auto plays that move), then the
   *  game's AI for every move after, until a unit of ours is up again, the
   *  fight ends or `limit` moves were played (0 = no limit). Rejects when
   *  another ask has overtaken the session. `resume` continues a STOPPED
   *  shadow instead: the stop is lifted, nothing is played, and the answer
   *  is where it stands. `autoOurs`: no unit of ours stops it — the game's
   *  Auto plays them all (a play-ahead with no plan to decide). `enemy`:
   *  the first enemy up gives this answer instead of the game's AI's.
   *  `quick`: the enemy's moves are played many to a request, with no rows
   *  for them — where they lead, not what they were (the BEST line). */
  shadowAdvance: (
    session: number,
    pick: ShadowPick | null,
    limit: number,
    resume = false,
    autoOurs = false,
    enemy: ShadowPick | null = null,
    quick = false,
  ) =>
    invoke<ShadowStand>("shadow_advance", {
      session,
      pick,
      limit,
      resume,
      autoOurs,
      enemy,
      ...(quick && { quick }),
    }),
  /** The answers the enemy up where the shadow `session` stands could give
   *  besides the game's AI's, at most `cap` — each castable skill once, on
   *  one target, the kit's last first. (A move BEST judges plays each
   *  single-target hit on every target; this search ahead does not.) Empty
   *  where a unit of ours is up. */
  shadowReplies: (session: number, cap: number) =>
    invoke<ShadowPick[]>("shadow_replies", { session, cap }),
  /** Closes the shadow `session`, if it is still the open one. */
  shadowClose: (session: number) => invoke<void>("shadow_close", { session }),
  /** The game's frame cap lifted for `ms` while BEST searches (0 = given
   *  back); a lease the bridge ends by itself. */
  gameUncap: (ms: number) => invoke<unknown>("game_uncap", { ms }),
  /** The engine's buffer pools shared between a kept point and its copies
   *  (the default) or copied (`battle.copyFight`'s `sharePools: false`). */
  shadowSharePools: (on: boolean) => invoke<void>("shadow_share_pools", { on }),
  /** The statistics' per-hit records copied with a kept point (the
   *  default) or shared with its copies (`battle.copyFight`'s
   *  `shareTurnStatistics: true`). */
  shadowShareTurnStatistics: (on: boolean) => invoke<void>("shadow_share_turn_statistics", { on }),
  /** Marks where the shadow `session` stands, to come back to with
   *  `shadowRestore`. Answers the mark. */
  shadowMark: (session: number) => invoke<number>("shadow_mark", { session }),
  /** Releases `marks` of the shadow `session` on the game's heap; the others
   *  keep their numbers, and a released one is stale to `shadowRestore`. */
  shadowUnmark: (session: number, marks: number[]) =>
    invoke<void>("shadow_unmark", { session, marks }),
  /** Builds the shadow `session` again at `mark`, every later mark dropped
   *  — and this one too unless `keep`; `keepLater` keeps the later ones. */
  shadowRestore: (session: number, mark: number, keep: boolean, keepLater = false) =>
    invoke<ShadowStand>("shadow_restore", { session, mark, keep, keepLater, bare: false }),
  /** `shadowRestore` reading no board: one hop less, for a search that
   *  knows where it stands. */
  shadowRestoreBare: (session: number, mark: number, keep: boolean) =>
    invoke<null>("shadow_restore", { session, mark, keep, keepLater: false, bare: true }),
  /** One try of the damage search in ONE request: the shadow back at `mark`
   *  (kept, later marks dropped), `pick` played, the enemy played quick, a
   *  board without stats at the stop (no board-model board). */
  shadowTry: (session: number, mark: number, pick: ShadowPick) =>
    invoke<ShadowStand>("shadow_try", { session, mark, pick }),
  /** Every one of `picks` played from `mark` as `shadowTry` plays one, the
   *  casts in one request where they can be (`shadow_try_many`): a stand per
   *  pick, in order, and the pick the copy stands on after. `clock`: the
   *  picks' boards are read for their clocks only (a try nothing is cast
   *  after; `battle::BoardRead::Clock`). */
  shadowTryMany: (
    session: number,
    mark: number,
    picks: ShadowPick[],
    first?: ShadowPick,
    clock = false,
  ) =>
    invoke<ShadowTries>("shadow_try_many", {
      session,
      mark,
      picks,
      first: first ?? null,
      clock,
    }),
  /** The board where the shadow `session` stands, as the board model reads
   *  it; null between waves. */
  shadowBoard: (session: number) => invoke<Board | null>("shadow_board", { session }),
  /** Distinct effect kinds in the skill corpus (plan-editor picker, offline). */
  effectKinds: () => invoke<string[]>("effect_kinds"),
  /** What the backend learned from the game after this build (new
   *  champions' skill slots, new status families) — merged into the UI's
   *  own tables once at start. */
  learnedGameData: () =>
    invoke<{
      skillSlots: Record<string, [number, number, number]>;
      /** Element by champion type id: every base type, and a variant only
       *  where it differs from its base. */
      affinities: Record<string, string>;
      families: Record<
        string,
        { kind: string; category: "buff" | "debuff" | "neutral"; ids: number[] }
      >;
    }>("learned_game_data"),
  /** The game's names in the client's language, as last read (`game_names.rs`). */
  gameNames: () => invoke<GameNamesData>("game_names"),
  /** Reads the client language's names again now; answers when done. */
  gameNamesRead: () => invoke<GameNamesStatus>("game_names_read"),
  /** Hero corpus name search (champ pickers for swap rules/conditions, offline). */
  heroSearch: (query: string, limit?: number) =>
    invoke<HeroRow[]>("hero_search", { query, limit: limit ?? null }),
  /** Base sheets for the named champion TYPES, by exact id (offline). */
  heroStats: (typeIds: number[]) =>
    invoke<Record<string, HeroBaseStats>>("hero_stats", { typeIds }),
  /** What each champion's skills do, by type id — the status type ids they
   *  place and the Other Effects keys (SSOT `battle.formula.champEffects`).
   *  Offline, from the skill corpus; the Champions screen's effect filter. */
  heroEffects: (typeIds: number[]) =>
    invoke<Record<string, HeroEffects>>("hero_effects", { typeIds }),
  /** Faction enum name → the game's localized display name (16 live factions). */
  factionLabels: () => invoke<Record<string, string>>("faction_labels"),
  /** The account's full champion roster (team/plan pickers). */
  roster: () => invoke<RosterChamp[]>("roster"),
  /** A hero's castable kit from the corpus (plan authoring, offline). */
  heroKit: (typeId: number, withPassives = false) =>
    invoke<KitSkill[]>("hero_kit", { typeId, withPassives }),
  /** What the named champion TYPES spawn mid-fight — a boss's adds, which a
   *  stage's own line-up never lists. Keyed by type id; a champion who
   *  summons nothing is absent. */
  heroSummons: (typeIds: number[]) =>
    invoke<Record<string, SummonedUnit[]>>("hero_summons", { typeIds }),
  /** Corpus text for skill ids (kit, relic, blessing, mastery) — offline. */
  skillTexts: (typeIds: number[]) => invoke<Record<string, SkillText>>("skill_texts", { typeIds }),
  /** WRITE: opens the screen a team's fight starts from (the dungeon
   *  region, the named clan boss, the arena) — explicit user action only.
   *  Resolves to what is left to do in game. */
  openPlace: (fight: { t: string }) => invoke<UiMsg>("open_place", { fight }),
  /** WRITE PATH — re-enters the place and starts the fight again, which is
   *  what an at-end `retry` does in a mode whose result screen has no restart
   *  button. Closes the finish dialog first (navigation happens behind it).
   *  SPENDS the place's energy or keys, so it only ever runs off a rule the
   *  user authored, inside their retry budget. */
  restartPlace: (fight: { t: string }, switches: FightSwitches) =>
    invoke<{
      started: boolean;
      /** It cannot be re-entered from here, and the long way must not be
       *  tried either: the run ends. Absent = false. */
      blocked?: boolean;
      detail: UiMsg;
    }>("restart_place", { fight, switches }),
  /** WRITE PATH — accepts the result on screen, so the game counts it. At
   *  the Hydra and the Chimera that SPENDS the key; a place paid at the
   *  start has nothing to press and answers false. Only ever the battle goal's own
   *  accept verdict (docs/battle-runs.md). */
  acceptResult: () => invoke<boolean>("accept_result"),
  /** What one battle at a place costs and when the game takes it — static
   *  data, so it is known before anything opens. Null where the price is not
   *  read (arenas, Doom Tower, Cursed City). */
  placeCost: (fight: { t: string }, switches: FightSwitches) =>
    invoke<PlaceCost | null>("place_cost", { fight, switches }),
  /** The open picker's own price for the battle it would start; empty when
   *  it shows a price with nothing in it (free), null when no picker is open
   *  or it has no price at all. */
  pickerPrice: () => invoke<PickerPriceRow[] | null>("picker_price"),
  /** WRITE PATH — STOP: gives the running battle up and leaves its result
   *  screen up, NOT accepted (at the Hydra and the Chimera the key is kept);
   *  the next `openPlace` leaves it — the only unaccepted result it will throw away.
   *  Never for the Demon Lord — `gameRestart` is its Stop. */
  stopBattle: () => invoke<boolean>("stop_battle"),
  /** Whether a champion picker the app can field a team on is open. */
  pickerOpen: () => invoke<boolean>("picker_open"),
  /** The champions (hero instance ids) who fought the Hydra this rotation,
   *  on any difficulty — the game takes each once. Null when it will not
   *  read. Nothing is opened. */
  hydraUsedHeroes: () => invoke<number[] | null>("hydra_used_heroes"),
  /** Why the Hydra would refuse these champions (hero instance ids) — some
   *  fought there this rotation — or null when it takes them. The rule the
   *  start itself applies. Nothing is opened. */
  hydraRefusal: (heroIds: number[]) => invoke<UiMsg | null>("hydra_refusal", { heroIds }),
  /** The squad the OPEN picker holds right now, by hero instance id — null
   *  when no picker is on screen (or one is, but would not answer).
   *
   *  A live read with no memory: it is true only while the player has the
   *  picker up, so a surface offering it must re-ask rather than remember. */
  pickerSquad: () => invoke<number[] | null>("picker_squad"),
  /** The game's Saved Teams the OPEN picker holds selected, by preset id —
   *  [] when none, null when no picker is on screen (or it would not answer).
   *  A run reads them before it leaves the picker and puts them back after it
   *  opens the stage again (`RunOptions.presets`). */
  pickerPresets: () => invoke<number[] | null>("picker_presets"),
  /** WRITE (the picker; the first draw is free) — the champions drawn for
   *  the fight on the open Grim Forest picker, drawing them first when none
   *  are (its own Draw Champions, the pop-up confirmed; never a redraw).
   *  null = no Grim Forest picker open. */
  grimForestDraw: (difficulty: string) =>
    invoke<number[] | null>("grim_forest_draw", { difficulty }),
  /** READ — a difficulty's Golden Goblin damage tiers by zone name (lowest
   *  first), and how many each of the goblin slots `slots` (slot names, as
   *  foggy-forest-map.json spells them) reached; null = the forest would not
   *  read. Only goblin slots may be named. */
  grimForestGoblins: (difficulty: string, slots: string[]) =>
    invoke<GoblinTiers | null>("grim_forest_goblins", { difficulty, slots }),
  /** WRITE (SPENDS ONE REDRAW TOKEN) — draws the open Grim Forest picker's
   *  champions again and answers the new draw; null = no Grim Forest picker. */
  grimForestRedraw: (difficulty: string) =>
    invoke<number[] | null>("grim_forest_redraw", { difficulty }),
  /** WRITE (a screen) — the trait card ids a Grim Forest squad level-up
   *  offers, its level-up pop-up closed first; with `difficulty`, cards its
   *  squad has waiting are waited for, the map left to bring their pop-up up.
   *  See `CardOffer`. */
  grimForestCards: (difficulty?: string) =>
    invoke<CardOffer>("grim_forest_cards", { difficulty: difficulty ?? null }),
  /** WRITE (a card taken is kept for the rotation) — takes `card` from the
   *  open offer; false = not offered, or not taken. */
  grimForestTakeCard: (card: number) => invoke<boolean>("grim_forest_take_card", { card }),
  /** WHERE the open picker's fight is, as the game's own stage id — null when
   *  no picker is on screen, or one is but will not say.
   *
   *  The stage id rather than the region because it is the only handle the
   *  picker actually gives up: its region/area getters answer with opaque enum
   *  boxes, and the dialog's name cannot tell six dungeons apart. Resolve the
   *  region from the id (`placeOfStageId`), which is also what names the
   *  Observatory bonus row a fight counts towards (`placeArea`). */
  pickerStage: () => invoke<number | null>("picker_stage"),
  /** The open picker's boxes as the game shows them; null with no picker. */
  pickerSwitches: () => invoke<FightSwitches | null>("picker_switches"),
  /** HUD driver state (read-only; the half-auto loop polls this). */
  battleHudInput: () => invoke<HudInput>("battle_hud_input"),
  /** Whether a battle is on screen — one read, where `battleHudInput` reads
   *  the whole skill bar (read-only). */
  battleOnScreen: () => invoke<boolean>("battle_on_screen"),
  /** The player is in a match the app must not leave: a battle on screen,
   *  or a Live Arena search or draft (which show no battle). Rejects when
   *  the game did not answer. */
  matchOnScreen: () => invoke<boolean>("match_on_screen"),
  /** Whether a result screen is up, any mode — a quick battle's end (read-only). */
  battleResultUp: () => invoke<boolean>("battle_result_up"),
  /** WRITE: turns the running fight's Auto off (true when it was on) —
   *  explicit user action only. */
  battleAutoOff: () => invoke<boolean>("battle_auto_off"),
  /** WRITE: turns the running fight's Auto back on (true when it was off) —
   *  Resume of a run whose Auto battle Pause handed over. */
  battleAutoOn: () => invoke<boolean>("battle_auto_on"),
  /** WRITE: presses Continue on the pause the game raised itself near its
   *  turn cap (true when it did) — never on the player's own pause. */
  battleResumeTurnLimit: () => invoke<boolean>("battle_resume_turn_limit"),
  /** WRITE: one-turn in-game-auto flick — explicit user action only. */
  battleFlickAuto: () => invoke<FlickReport>("battle_flick_auto"),
  /** WRITE: cast skill `skillTypeId` (kit slot `kitIndex`, kit_skill_ids
   *  order, names it in the report) at a target battle-instance id —
   *  explicit user action only. The game checks the skill and the target
   *  first: one it would not take is never sent. */
  battleCast: (kitIndex: number, skillTypeId: number, targetHeroId: number, targetLabel?: string) =>
    invoke<CastReport>("battle_cast", {
      kitIndex,
      skillTypeId,
      targetHeroId,
      targetLabel: targetLabel ?? null,
    }),
  /** WRITE: give the running fight up (the plan's GIVE UP skill priority) — explicit user
   *  action only, and it ends the battle for the whole team. */
  battleGiveUp: () => invoke<GiveUpReport>("battle_give_up"),
  /** Whether a fight is running, as the recorder last saw it. Reads a local
   *  flag — it costs the GAME nothing, which is what makes it safe to ask
   *  from a back-off check that exists to spare the game work. */
  inBattle: () => invoke<boolean>("in_battle"),
  recorderFights: () => invoke<FightMeta[]>("recorder_fights"),
  /** Tags the fight in flight with who played it and what was decided. The
   *  recorder watches the engine and cannot know either; without this both
   *  died with the run and an archived fight showed a bare move list.
   *
   *  Resolves FALSE when no fight is being recorded yet — the runner fields its
   *  team a beat before the recorder opens the fight, so an early tag is
   *  normal and the caller tries again rather than writing onto the fight
   *  before it. */
  /** `farmRunId`: the farm run playing this battle, if one is — what the
   *  battle history folds that run into one row by. */
  recorderTag: (teamId: string | null, decisions: Decisions, farmRunId: string | null = null) =>
    invoke<boolean>("recorder_tag", { teamId, decisions, farmRunId }),
  /** A fight's turn timeline; `from` asks only for the steps at or after
   *  that index, as `recorderHistory`'s does. */
  recorderTimeline: (fight: number, from?: number) =>
    invoke<TurnMeta[]>("recorder_timeline", { fight, from }),
  /** What the plan and the aim decided in a fight, by turn — the move list's
   *  second lines, kept with the recording so a fight reopened from the
   *  archive still shows them. Apart from `recorderFights`, which is polled:
   *  a long fight's map is a line per turn. */
  recorderDecisions: (fight: number) => invoke<Decisions>("recorder_decisions", { fight }),
  recorderSnapshot: (fight: number, index: number) =>
    invoke<BattleSnapshot | null>("recorder_snapshot", { fight, index }),
  /** The board a move ROW (`HistoryEntry.index`) STARTS on, its unit up and
   *  about to choose; one past the last row is the end. */
  recorderBoard: (fight: number, row: number) =>
    invoke<BattleSnapshot | null>("recorder_board", { fight, row }),
  /** Exact casts of the turn's window (empty if the log read failed). */
  recorderActions: (fight: number, index: number) =>
    invoke<BattleAction[]>("recorder_actions", { fight, index }),
  /** A fight's history rows — one per turn, who acted with what. `from` asks
   *  only for turns at or after that index, so a LIVE fight is read once per
   *  turn instead of re-read whole every turn (BACKLOG D11). */
  recorderHistory: (fight: number, from?: number) =>
    invoke<HistoryEntry[]>("recorder_history", { fight, from }),
  /** Per-enemy-slot tuning observed in real fights, keyed by stage id — the
   *  half of a stage's enemy sheet that is not in static data (BACKLOG C13).
   *  A stage absent here has never been fought, so its numbers are unknown
   *  rather than absent. */
  stageTuning: () => invoke<Record<string, SlotModifiers[]>>("stage_tuning"),
  recorderExport: (fight: number) => invoke<string>("recorder_export", { fight }),
  /** `packed`: `data` is an archived battle's own file (`.json.zst`), base64. */
  recorderImport: (data: string, packed = false) =>
    invoke<number>("recorder_import", { data, packed }),

  /** Archived fights matching `filter`, NEWEST first. Reads the archive's
   *  index only, so listing stays cheap however deep the archive is. `page`
   *  takes `limit` fights after the first `offset` — a list reads the
   *  archive a page at a time; absent = all of them. */
  fightArchiveList: (filter?: FightFilter, page?: { offset: number; limit: number }) =>
    invoke<FightDigest[]>("fight_archive_list", {
      filter: filter ?? null,
      offset: page?.offset ?? null,
      limit: page?.limit ?? null,
    }),
  /** The fights held in MEMORY as the same digests — the LIVE one included,
   *  from its first turn.
   *
   *  A fight only reaches the archive when it ends, so a list built from
   *  `fightArchiveList` alone cannot show the battle being fought right now.
   *  Union the two and dedupe by `key`: the archived row replaces the live one
   *  once it is written, since both come from the same digest of the same
   *  fight. */
  recorderDigests: () => invoke<FightDigest[]>("recorder_digests"),
  /** Loads an archived fight into the replay recorder and answers its index
   *  there — how a fight older than the in-memory window is opened. */
  fightArchiveOpen: (key: string) => invoke<number>("fight_archive_open", { key }),
  /** One fight's digest derived afresh from its capture, so an older digest
   *  answers fields added since. Reads only — the replay window is not
   *  touched, unlike `fightArchiveOpen`. */
  fightArchiveDigest: (key: string) => invoke<FightDigest>("fight_archive_digest", { key }),
  icon: (kind: string, id: string) => invoke<string | null>("icon", { kind, id }),
  /** `icon` for many ids of one kind, in ONE reply — the backend asks the game
   *  once per chunk instead of once per id (and pays its pacing gate once per
   *  chunk too). Ids whose art isn't loaded yet are absent from the map. */
  icons: (kind: string, ids: string[]) => invoke<Record<string, string>>("icons", { kind, ids }),

  /** Sprite NAME per artifact id (the game's own gear art identity); ids the
   *  game has no art for map to null. Batch one view's pieces per call. */
  artifactIconNames: (ids: number[]) =>
    invoke<Record<string, string | null>>("artifact_icon_names", { ids }),

  /** Champion-TAG display names (`marker id -> "Build I"`). The game's enum
   *  member names are internal, so tag labels must come from here. */
  markerNames: () => invoke<Record<string, string>>("marker_names"),
  /** BlessingTypeId → the blessing's 600xxx grant skill (offline corpus join).
   *  A blessing's ART is that skill's sprite, so this is how the roster draws
   *  blessing icons. */
  blessingSkills: () => invoke<Record<string, number>>("blessing_skills"),
  /** Relic id → its 3000xxx grant skills (a relic may carry several). Same
   *  purpose as `blessingSkills`: a relic's ART is its grant skill's sprite,
   *  and the skill corpus never ships web-side. Exact by construction — the
   *  static record states the link, so this needs no name join. */
  relicSkills: () => invoke<Record<string, number[]>>("relic_skills"),

  saveExport: (fileName: string, dataB64: string) =>
    invoke<string>("save_export", { fileName, dataB64 }),

  /** Write TEXT to Downloads\Rüstmeister and answer with the path. The one door
   *  every export uses: a browser-style `<a download>` does nothing in the
   *  Tauri webview (no download manager), and `save_export` speaks base64, so
   *  the UTF-8 → base64 hop lives here once rather than at each call site. */
  saveTextExport: (fileName: string, text: string) =>
    invoke<string>("save_export", { fileName, dataB64: base64Utf8(text) }),

  /** READ-ONLY fast bridge sweep → index.db (vault + champions; existing
   *  oracle captures are preserved and refresh per champion on selection).
   *
   *  `quiet` marks the background POLL, which the backend defers while a
   *  fight is running — its bulk reads are what stutter the game, and nothing
   *  it would learn can change mid-battle. A user-pressed Sync omits it and
   *  always reads, walking the whole vault. `patch` always reads too, but
   *  only the pieces that are new or changed, as the poll does. */
  storeSync: (quiet = false, patch = false) =>
    invoke<StoreSyncReport>("store_sync", { quiet, patch }),
  /** Refresh ONE champion's oracle stat capture (called automatically on
   *  selection while the bridge is online).
   *
   *  Cheap when nothing changed: the backend fingerprints what the sheets
   *  depend on and hands back the stored ones rather than re-running ~9
   *  bridge round-trips. `force` skips that gate — for the user explicitly
   *  asking to re-read a champion whose masteries moved in game, which is the
   *  one change no counter the game exposes can see. */
  storeCaptureHero: (heroId: number, typeId: number, force = false) =>
    invoke<unknown>("store_capture_hero", { heroId, typeId, force }),
  /** The stored account (null account_id → most recently synced).
   *
   *  `known` passes the `familyMs` tags the caller already holds a decode
   *  for: any heavy family still on that tag comes back as
   *  `{unchanged:true}` instead of its content, which on a full account keeps
   *  ~25 MB of vault off the IPC hop and out of `JSON.parse`. Callers that
   *  hold nothing simply omit it and get the whole dump. Splicing the held
   *  copy back in is `mergeKnownFamilies`. */
  storeGet: (accountId?: string, known?: KnownFamilies) =>
    invoke<StoreDump | null>("store_get", {
      accountId: accountId ?? null,
      known: known ?? null,
    }),
  storeAccounts: () => invoke<StoreAccountRow[]>("store_accounts"),
  storeSaveBuild: (
    accountId: string,
    id: string,
    championId: number,
    name: string,
    locked: boolean,
    build: unknown,
  ) => invoke("store_save_build", { accountId, id, championId, name, locked, build }),
  /** Forgets a stored account here (its synced data, its presets, builds,
   *  history). The shared backup is rewritten without it. */
  storeDeleteAccount: (accountId: string) =>
    invoke("store_delete_account", { accountId }).finally(() => familyCache.clear()),
  /** What an account file of this account would weigh, part by part. */
  accountExportPreview: (accountId: string) =>
    invoke<AccountExportPreview>("account_export_preview", { accountId }),
  /** Writes one account into a zip in Downloads\Rüstmeister. Keys, chats,
   *  folder paths and the other accounts never go in. */
  accountExport: (accountId: string, parts: AccountFileParts, note: string) =>
    invoke<AccountExported>("account_export", { accountId, parts, note }),
  /** What an account file holds. Imports nothing. */
  accountFileRead: (path: string) => invoke<AccountFilePeek>("account_file_read", { path }),
  /** Adds the file's account under `name`; answers with its id. The user's
   *  own accounts are refused. */
  accountImport: (path: string, name: string) =>
    invoke<string>("account_import", { path, name }).finally(() => familyCache.clear()),
  /** Opens the folder with an imported account's logs and battles. */
  accountFilesShow: (accountId: string) => invoke("account_files_show", { accountId }),
  /** Shows a file of Downloads\Rüstmeister in Explorer. */
  exportShow: (name: string) => invoke("export_show", { name }),
  storeDeleteBuild: (accountId: string, id: string) =>
    invoke("store_delete_build", { accountId, id }),
  storeSaveSettings: (accountId: string, championId: number, settings: unknown) =>
    invoke("store_save_settings", { accountId, championId, settings }),
  /** Save (or overwrite) a named optimizer config. `championId` is the
   *  champion it was built FOR — a label, not a pin; the payload may carry a
   *  finished run's results alongside the settings. */
  storeSavePreset: (
    accountId: string,
    id: string,
    name: string,
    championId: number | null,
    preset: unknown,
  ) => invoke("store_save_preset", { accountId, id, name, championId, preset }),
  storeDeletePreset: (accountId: string, id: string) =>
    invoke("store_delete_preset", { accountId, id }),
  /** A champion's last finished run, so Results survives an app restart. */
  storeSaveRun: (accountId: string, championId: number, run: unknown) =>
    invoke("store_save_run", { accountId, championId, run }),
  /** The optimizer's run HISTORY (the list beside the champion picker). `setup`
   *  is the settings the run scored — with the champion, its identity: the
   *  same setup on the same champion replaces its earlier row. `meta` is what
   *  the list renders, `entry` the full record fetched on pick. The store
   *  applies the configured cap on add and on list. */
  storeHistoryAdd: (
    accountId: string,
    id: string,
    championId: number,
    setup: unknown,
    meta: unknown,
    entry: unknown,
  ) => invoke("store_history_add", { accountId, id, championId, setup, meta, entry }),
  storeHistoryList: (accountId: string) =>
    invoke<StoredHistoryRow[]>("store_history_list", { accountId }),
  storeHistoryGet: (accountId: string, id: string) =>
    invoke<unknown>("store_history_get", { accountId, id }),
  /** Removes history rows, answering how many actually went — locked rows are
   *  refused by the store, so the count can be short of `ids.length`. */
  storeHistoryDelete: (accountId: string, ids: string[]) =>
    invoke<number>("store_history_delete", { accountId, ids }),
  /** Pins/unpins one run: a locked one outlives the cap and Clear all. */
  storeHistorySetLocked: (accountId: string, id: string, locked: boolean) =>
    invoke("store_history_set_locked", { accountId, id, locked }),
  /** App-own tags (the list + champion and gear memberships); the pool
   *  filter reads the champion side. */
  storeSaveTags: (accountId: string, tags: unknown) =>
    invoke("store_save_tags", { accountId, tags }),
  /** Gear statistics — the record of this app's own upgrade runs
   *  (see gearStats.ts). */
  storeSaveGearStats: (accountId: string, stats: unknown) =>
    invoke("store_save_gear_stats", { accountId, stats }),
  /** Takes one piece up to `target` — ONE call, no game UI opened. SPENDS
   *  SILVER and cannot be undone; the outcome is measured (level and silver
   *  either side). `inbox` names where the piece lies: unclaimed gear is
   *  levelled in the inbox, and the vault location would be ignored for it. */
  upgradePiece: (account: string, artifactId: number, target: number, inbox: boolean) =>
    invoke<UpgradeLevelOutcome>("upgrade_piece", { account, artifactId, target, inbox }),
  /** The FULL vault rows of a few pieces, in the `/artifacts` shape the store
   *  sync decodes — for refreshing what a run just changed. Reading the whole
   *  vault back for that costs 3.2 s and 5.5 MB on a large account; this is
   *  proportional to the ids. Decode with `decodePiece` so a refreshed piece
   *  is built exactly as the sync would build it. */
  artifactRows: (ids: number[]) => invoke<{ artifacts: unknown[] }>("artifact_rows", { ids }),
  /** Teams — champion pools + gear snapshots (the Teams page; model.ts Teams). */
  storeSaveTeams: (accountId: string, teams: unknown) =>
    invoke("store_save_teams", { accountId, teams }),
  /** The optimizer's run queue (see optimizer/queue.ts). */
  storeSaveOptimizerQueue: (accountId: string, queue: unknown) =>
    invoke("store_save_optimizer_queue", { accountId, queue }),
  /** Optimizer UI state (last selected champion) per account. */
  storeSaveUi: (accountId: string, ui: unknown) => invoke("store_save_ui", { accountId, ui }),
  /** Marks the vault as MOVED after an in-app equip, so everything keyed on
   *  the gear's content tag (`gearChangedMs` — the Results tab's "your gear
   *  changed since this run") stops describing an account that has changed
   *  underneath it. Touches the tag only; the gear itself arrives on the next
   *  sync. */
  storeTouchVault: (accountId: string) => invoke("store_touch_vault", { accountId }),
  /** Brings the store forward after an equip WITHOUT the whole-vault walk:
   *  the named pieces are re-read in the `/artifacts` shape, the roster whole,
   *  and the game's change counters stored so the next sync finds nothing to
   *  do. `ids` is every piece the equip touched (landed, displaced, taken).
   *
   *  Answers TRUE when the store was brought forward. False means a read did
   *  not come back and the counters were left alone — the next sync then walks
   *  the vault exactly as it does today, so the caller still marks the tag. */
  storeRefreshAfterEquip: (accountId: string, ids: number[]) =>
    invoke<boolean>("store_refresh_after_equip", { accountId, ids }),
  /** Re-reads the named champions from the game now and stores their rows
   *  (a level edit moves nothing the 60 s sync watches); one no longer held
   *  leaves the roster. Answers whether the stored roster changed. */
  championsRefresh: (accountId: string, ids: number[]) =>
    invoke<boolean>("champions_refresh", { accountId, ids }),
  /** The events and tournaments running now, with their milestones; `all`: also the announced and finished ones
   *  the game still knows. */
  eventsNow: (all = false) => invoke<GameEvent[]>("events_now", { all }),
  /** The game's XP and rank-up tables, chickens, brews and XP Boost, and the
   *  champion XP and energy of each stage asked for. */
  levelingNow: (stageIds: number[]) => invoke<LevelingNow>("leveling_now", { stageIds }),
  /** These champions' mastery scrolls; one that does not read is not listed.
   *  A read. */
  masteryScrolls: (heroIds: number[]) => invoke<HeroScrolls[]>("mastery_scrolls", { heroIds }),
  /** How many the account holds of each of these black-market items. A read. */
  heldItems: (items: string[]) => invoke<ResourceMap>("held_items", { items }),
  /** Locks (or unlocks) champions in the game. Answers the ids whose lock
   *  does not read as asked afterwards; empty = all set. A WRITE. */
  setHeroLocks: (account: string, heroIds: number[], lockedOn: boolean) =>
    invoke<number[]>("set_hero_locks", { account, heroIds, lockedOn }),

  /** The exact search, straight off the account store (pool builds in Rust). */
  optimizerRunAccount: (accountId: string, championId: number, settings: unknown) =>
    invoke<OptimizerRunResult>("optimizer_run_account", { accountId, championId, settings }),
  /** A finished run's builds RE-DERIVED on the champion sheet `settings` name
   *  now — the metamorph form above all: same gear, same ranking, the totals
   *  and expected damage recomputed on that sheet by the search's own
   *  functions. `currentDamage` is the reference row's on the same sheet.
   *  `gone`: pieces the vault no longer holds, as last seen — a team's sold
   *  piece still counts in its saved build. `potentials`: a run's divisors —
   *  each build is then SCORED on them, comparable with that run's own. */
  optimizerRetotalBuilds: (
    accountId: string,
    championId: number,
    settings: unknown,
    builds: SolverBuild[],
    gone: SolverPiece[] = [],
    potentials: Potentials | null = null,
  ) =>
    invoke<{ builds: SolverBuild[]; currentDamage: number | null }>("optimizer_retotal_builds", {
      accountId,
      championId,
      settings,
      builds,
      gone,
      potentials,
    }),
  /** The CURRENTLY WORN gear's score, against a finished run's own divisors.
   *
   *  The reference row's score is a fraction of what is reachable, and only a
   *  run's ghost pass establishes that divisor — so it cannot be recomputed
   *  from nothing. `potentials` is the run's, kept for exactly this: equipping
   *  one of its builds changes the loadout the row describes, and the stored
   *  number then belongs to gear she no longer wears.
   *
   *  Ask only while the run's settings still stand: the divisors measure one
   *  pool under one set of rules, so a score against them after a settings
   *  edit would be a fraction of a ceiling nobody is aiming at any more. */
  optimizerScoreWorn: (
    accountId: string,
    championId: number,
    settings: unknown,
    potentials: Potentials,
  ) => invoke<number>("optimizer_score_worn", { accountId, championId, settings, potentials }),
  /** The pool as the next run would build it (counts, drop reasons, pruning). */
  optimizerPoolPreview: (accountId: string, championId: number, settings: unknown) =>
    invoke<PoolPreview>("optimizer_pool_preview", { accountId, championId, settings }),
  /** Per-stat achievable ceilings (single-stat ghost runs under the current
   *  restrictions) — background work; a newer request or a starting run
   *  kills it (`complete: false` → discard). `part` picks the tier: the UI
   *  chains "stats" → "ehp" → "damage" cheapest-first so the instant cells
   *  never wait behind the time-capped curve ghosts. */
  optimizerStatCeilings: (
    accountId: string,
    championId: number,
    settings: unknown,
    part?: "stats" | "ehp",
  ) =>
    invoke<StatCeilings>("optimizer_stat_ceilings", {
      accountId,
      championId,
      settings,
      part: part ?? null,
    }),
  /** The account-wide sell lens (Gear screen): every champion with stored
   *  optimizer settings judges the vault through its own run config; only
   *  pieces beaten under every lens that considered them qualify. */
  optimizerSellCandidates: (accountId?: string) =>
    invoke<SellCandidates>("optimizer_sell_candidates", { accountId: accountId ?? null }),
  /** Reattach after a UI reload: active run + last finished result. */
  optimizerStatus: () => invoke<OptimizerStatus>("optimizer_status"),
  optimizerCancel: () => invoke("optimizer_cancel"),
  /** Soft pause/resume: the search parks at its next progress poll (moments,
   *  not instant) and resumes in place. */
  optimizerSetPaused: (paused: boolean) => invoke("optimizer_set_paused", { paused }),
  /** setKindId → ignore-DEF fraction one completion grants (Savage & co.). */
  optimizerSetIgnoreDef: () => invoke<Record<string, number[]>>("optimizer_set_ignore_def"),
  /** setKindIds whose set skill the damage model resolved (ignore-DEF or a
   *  damage multiplier) — the rest are the truly unscored procs. */
  optimizerScoredProcSets: () => invoke<number[]>("optimizer_scored_proc_sets"),

  /** The Damage row's skill picker: every damaging skill's profile, read
   *  on the run's own settings (`solverSettings`) — the same fight and the
   *  same sheet the run scores. */
  optimizerSkillProfile: (accountId: string, championId: number, settings: unknown) =>
    invoke<SkillDamageProfile[]>("optimizer_skill_profile", { accountId, championId, settings }),
  /** EVERY champion's STRONGEST damaging skill, as expected damage on the
   *  gear she wears — the roster surfaces' damage column.
   *
   *  Not the optimizer's Damage: that scores A1 (or whatever the champion's
   *  own config picked) on the crit-hit reading, against HER scenario. This
   *  compiles every damaging skill and takes the best, on the AVERAGE crit
   *  reading (her real C.RATE), against ONE enemy for the whole roster — so
   *  the column compares champions instead of scenarios. The two numbers
   *  disagree by design.
   *
   *  Background work: a newer request or a starting run preempts it
   *  (`complete: false` → the rows are a partial roster, discard them).
   *
   *  `championIds` narrows the sweep to the champions named — the ones whose
   *  own damage inputs moved. Omit it for the whole roster. The answer then
   *  covers only those champions, so the caller MERGES it into what it already
   *  holds rather than replacing it (see `useRosterDamage`). */
  optimizerRosterDamage: (
    accountId: string,
    damage: ScenarioConfig,
    context?: ChampionContext,
    championIds?: number[],
  ) =>
    invoke<RosterDamage>("optimizer_roster_damage", {
      accountId,
      damage,
      context: context ?? null,
      championIds: championIds ?? null,
    }),
  /** The Scenario tab's Combat-effects rows: the champion's battle-proc
   *  mastery grants with their damage channels, flat riders vs the given
   *  enemy, and the chance seeding each Never/%/Always control. */
  optimizerEffectRows: (accountId: string, championId: number, settings: unknown) =>
    invoke<ChampionEffectRow[]>("optimizer_effect_rows", { accountId, championId, settings }),
  /** The digest a run of `settings` would carry against the account NOW —
   *  the Results tab compares it with the stored run's own `inputDigest`.
   *  Null without a stat capture. */
  optimizerInputDigest: (accountId: string, championId: number, settings: unknown) =>
    invoke<string | null>("optimizer_input_digest", { accountId, championId, settings }),
  /** Our gear model over concrete pieces — parity vs the oracle capture.
   *  Set definitions live Rust-side (embedded corpus), same as a run. */
  optimizerGearBonus: (input: { pieces: SolverPiece[]; base: number[]; set_amplifier?: number }) =>
    invoke<number[]>("optimizer_gear_bonus", { input }),
};

/** The wire shape of the Scenario tab's aura + area block (Rust
 *  `pool::UiContext`). Written here rather than imported from the optimizer
 *  model so api.ts stays the one place the backend contract is stated;
 *  `ChampionContextConfig` in optimizer/model.ts is its editing twin. */
export type ChampionContext = {
  /** `amount`: points on ACC and RES, a fraction on every other axis. */
  aura: { axis: number; amount: number }[];
  area: string | null;
  areaBonuses: Record<string, Record<string, number>>;
};

/** One champion-level conditional effect (Scenario tab row) — mirrors
 *  Rust `pool::ChampionEffectRow`. */
export type ChampionEffectRow = {
  skillId: number;
  name: string | null;
  /** The grant skill's localized description — the row's in-game tooltip
   *  (may be a corpus placeholder; `skillDescription` filters those). */
  description: string | null;
  /** Channels at weight 1: ignore-DEF fraction, damage-multiplier delta,
   *  flat un-mitigated rider damage vs the configured enemy. */
  ig: number;
  dmul: number;
  rider: number;
  /** Damage-TAKEN reduction the grant gives the champion (fraction) —
   *  Improved Parry & co.; folds into eHP at the row's weight. */
  taken: number;
  /** Whether the Scenario turns the grant on right now. False with non-zero
   *  channels = its POTENTIAL (what it does when its condition holds, or a
   *  ramp's cap) — the row prefills Never, the % says how often. */
  active: boolean;
  /** What the Scenario does not say that the grant needs — our semantic
   *  slot names (`isBoss` = the target kind is unset) or a game token (a
   *  battle counter nobody reads yet). Empty + nothing read = the scenario
   *  answered no; the row is inactive, not a gap. */
  unresolved: string[];
  /** Prefill fraction (SSOT override, else decoded chance); null = fires
   *  whenever its condition holds. */
  chance: number | null;
  /** False = every channel reads zero in this scenario — listed for
   *  honesty, no live control. */
  modeled: boolean;
  /** When the channels are a potential read PER UNIT — a counter the app
   *  cannot read (a stack, the enemy's cooldown turns) or a Scenario count
   *  at zero pinned to one — the units, as our slot names or the game's
   *  tokens. Empty when the reading needed no such pin. */
  perUnit?: string[];
  /** The channels are a stacking bonus at its FULL stacks. */
  fullStacks?: boolean;
  /** What it adds to her own sheet at its best (relics, blessings): the
   *  stat axis and the flat points on the gearless sheet — and `share` when
   *  the line is `k ×` one of her stat totals, which the run scores per
   *  build. */
  stats?: { axis: number; value: number; share?: StatShare }[];
  /** Share of the enemy's ignore-DEF it cancels on her (eHP). */
  igCut?: number;
  /** What it adds only while one of her stats stands on one side of the
   *  enemy's — on top of `ig`/`dmul`/`taken`; the run turns each on per
   *  build. */
  gates?: StatGate[];
  /** The rider as `k ×` one of her stat totals, scored per build (Rust
   *  `pool::RowShare`); absent for a rider that does not move with her. */
  riderShare?: StatShare;
  /** A Live Arena gemstone read for another place: listed, scored 0. */
  liveArenaOnly?: boolean;
};

/** A value that is `k ×` one of her stat totals (`from`, a solver axis;
 *  Rust `pool::RowShare`). */
export type StatShare = { from: number; k: number };

/** One amplifier a grant adds only while one of her stats stands on one
 *  side of a threshold the enemy sets (Rust `combat::damage::StatGate`). */
export type StatGate = {
  /** The solver axis compared (HP..ACC). */
  axis: number;
  /** The axis TOTAL at which the comparison flips. */
  threshold: number;
  /** On above the threshold, else below it. */
  above: boolean;
  /** The threshold itself reads off (`>`/`<`), else on (`>=`/`<=`). */
  strict: boolean;
  /** What it adds while on: ignore-DEF fraction, damage-multiplier delta,
   *  damage-taken cut. */
  ig: number;
  dmul: number;
  taken: number;
  /** Live in this Scenario — else its channels are a potential. */
  active: boolean;
};

/** One active skill as the rotation reads it (Rust `pool::RotationCast`). */
export type RotationCast = {
  form: number;
  kitIndex: number;
  skillId: number;
  /** Turns between casts at the scored level; 0 = none. */
  cooldown: number;
  /** False = deals no damage, still uses its turns. */
  damaging: boolean;
  /** Casts per turn by default: once per cooldown, A1 the rest, times the
   *  form's share. */
  auto: number;
  /** Casts per turn the score uses. */
  casts: number;
};

/** The rotation as stored (Rust `pool::UiRotation`). */
export type RotationConfig = {
  /** A skill's weight by skill type id — relative, like a Stats priority,
   *  replacing its cooldown reading. */
  casts: Record<string, number>;
  /** A Mythical alternates, half her turns in each form and Metamorph
   *  cast; false = she stays in the form shown and never casts it. */
  bothForms: boolean;
};

/** The Scenario as sent to Rust (`pool::UiDamageConfig`, camelCase). The
 *  optimizer model's `DamageConfig` IS this shape; typed structurally here
 *  so api.ts stays free of the model module. */
export type ScenarioConfig = {
  priority: number;
  skillTypeId: number | null;
  critMode: string;
  ownShield: number;
  ownShieldFlat: number;
  ownHp: number;
  enemy: {
    hp: number;
    def: number;
    level: number;
    atk?: number;
    kind?: string | null;
    dungeon?: boolean;
    defDestroyed?: number;
    cruelty?: number;
    ignoreDef?: number;
    hpFrac?: number;
  };
  effects: Record<string, { mode: string; chance?: number }>;
  ownEffects: { key: string; tier: number | null }[];
  enemyEffects: { key: string; tier: number | null }[];
  counts: Record<string, number | null>;
  /** The skill rotation; null = only `skillTypeId` is scored. */
  rotation?: RotationConfig | null;
};
