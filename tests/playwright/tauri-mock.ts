/**
 * A fake Tauri backend, injected before the app's first line runs.
 *
 * The app is a Tauri desktop app: `src/api.ts` funnels EVERY backend call
 * through `invoke()`, and three modules additionally use `listen()` and
 * `getCurrentWindow()`. All of those read `window.__TAURI_INTERNALS__` — so
 * defining that object in an init script hands the real UI a complete,
 * deterministic backend while it runs in an ordinary Chromium page.
 *
 * What this buys: the whole front-end is testable without the game, without a
 * Rust build, and without a live account. What it deliberately does NOT cover:
 * the Rust command implementations and their serde contracts. A command
 * renamed or reshaped on the Rust side will keep passing here — those belong
 * to `cargo test` and to the truth-check probes.
 *
 * Adding a command: put it in DEFAULT_RESPONSES, keyed by the exact command
 * name from `src/api.ts`. Anything not listed rejects loudly (see below), so a
 * spec that reaches an unmocked path fails with the command name rather than a
 * silent undefined.
 */
import type { Page } from "@playwright/test";
import { SFC_SELECT_EVENT } from "../../src/appEvents";
import { BACKEND_MSG } from "../../src/appMessages";
import {
  DEFAULT_ARENA_META_CHANGED_ON,
  DEFAULT_ARENA_META_SHARE_PCT,
  DEFAULT_ARENA_REGEAR_PCT,
  DEFAULT_SPARE_SOUL_DAYS,
} from "../../src/appConsts";
import gameSurface from "../../shared/game-surface.json" with { type: "json" };

/** The game's fixed-point factor — stat values ride it on the wire. From the
 *  SSOT, the same import attribute the specs beside this one use. */
const FIXED_SCALE: number = gameSurface.battle.fixedScale;

/** A command's canned reply: a value, or a function of the command's args. */
export type Responder = unknown | ((args: Record<string, unknown>) => unknown);

/** One invoke the page made, as `readInvokeLog` hands it back. */
export type InvokeCall = { command: string; args: Record<string, unknown> };

/**
 * What the init script below puts on `window` for the spec side to reach —
 * spelled once, so the writer and every reader agree on it.
 */
type MockWindow = {
  /** Every invoke, in order. */
  __invokeLog: InvokeCall[];
  /** Pushes a backend event to whatever listens for it. */
  __emit: (name: string, payload: unknown) => void;
  /** Whether anything in the page listens for `name` yet. */
  __listening: (name: string) => boolean;
};

/**
 * An override that stays in flight long enough for a spec to observe the UI's
 * in-flight state (a button's "…" label, a spinner), then resolves. A function
 * responder cannot express a delay — `addInitScript` serializes its argument,
 * so only plain data crosses into the page — hence a sentinel the mock's
 * invoke recognizes.
 *
 * It resolves rather than hanging forever: a promise that never settles keeps
 * the page's work alive past the test, and with enough parallel workers the
 * browser dies mid-run (a crash landing on some unrelated spec, not this one).
 */
export const SLOW = { __mockSlowMs: 30_000, value: null } as const;

/** `SLOW` with a specific reply once the delay elapses. */
export function slow(value: unknown, ms = 30_000) {
  return { __mockSlowMs: ms, value };
}

/** A command that answers with raw bytes, as a Rust `ipc::Response` does. */
export function bytes(data: Uint8Array) {
  return { __mockBytes: [...data] };
}

/**
 * A `store_get` that LEARNS the whole-family writes: from the first
 * `store_save_teams` / `_tags` / `_optimizer_queue` / `_ui` on, the reply
 * is `dump` with that family replaced by what was saved — the way the real
 * store answers. For a screen that REMOUNTS and refetches (the Optimizer, on
 * every mount) after another screen wrote; the default store forgets, and
 * such a spec would only ever see the pristine dump come back.
 */
export function learns(dump: unknown) {
  return { __mockLearns: true, value: dump };
}

/**
 * A command that REJECTS, as a Rust `Err(String)` does — Tauri rejects with the
 * bare string, so a UI that shows `String(err)` shows exactly this message.
 */
export function fails(message: string) {
  return { __mockError: message };
}

/**
 * A command whose answer CHANGES: `first` for the opening `times` calls, then
 * `then` forever. For state the game reaches on its own — a battle scene that
 * takes a few seconds to load, a job that finishes.
 *
 * A sentinel rather than a function because `addInitScript` serializes its
 * argument, so only plain data crosses into the page.
 */
export function afterCalls(times: number, first: unknown, then: unknown) {
  return { __mockAfterCalls: times, first, then };
}

/**
 * A play-ahead's whole answer, served the way the app asks for one: the
 * stepped shadow opens, and its first advance plays every move. `stop`
 * defaults to the end where the answer says the fight finished, else to
 * the turn cap, so an unfinished answer is not played on forever.
 */
export function playedAhead(answer: {
  rows: unknown[];
  finished: boolean;
  won: boolean | null;
  turn: number;
  maxTurns: number;
  stop?: string;
  [more: string]: unknown;
}) {
  const stand = {
    session: 1,
    replayed: 0,
    snapshot: null,
    trials: [],
    ms: 0,
    ...answer,
    stop: answer.stop ?? (answer.finished ? "end" : "cap"),
  };
  return {
    shadow_open: { ...stand, rows: [], stop: "open", finished: false, won: null },
    shadow_advance: stand,
  };
}

/**
 * A command whose reply depends on the VALUE of one argument — the recorder
 * answering each turn index with that turn's snapshot. Values are keyed by
 * the argument's string form; an unlisted value resolves null.
 */
export function byArg(name: string, values: Record<string, unknown>) {
  return { __mockByArg: name, values };
}

/**
 * A LIST that grows as another command is polled: the first `perCall` rows
 * after one `driver` call, twice that after two, capped at the whole array.
 * A live fight is exactly this shape — the recorder's timeline lengthens by a
 * turn while the page polls `battle_state` — and no other sentinel can express
 * it (`afterCalls` steps once, `afterCommand` flips once).
 *
 * It exists to make GROWTH measurable: a spec can watch what the page refetches
 * as a fight gets longer, which is how a per-turn refetch of the whole fight
 * (quadratic allocation, BACKLOG D11) shows up as a count rather than a hunch.
 * `start` rows stand before the first call: a fight joined late, long already.
 */
export function growsPerCall(driver: string, rows: unknown[], perCall = 1, start = 0) {
  return { __mockGrowsPerCall: driver, rows, perCall, start };
}

/**
 * The LIVE snapshot beside a `growsPerCall` list: `rows[n]` on the nth call of
 * this same command, holding at the last one. A fight's turn counter advancing
 * is what makes the page notice the fight grew, so the two go together — the
 * timeline lengthens, and this is the poll that says so.
 */
export function advancesPerCall(rows: unknown[]) {
  return { __mockAdvancesPerCall: true, rows };
}

/**
 * A reply that changes once ANOTHER command has run: `before` until `command`
 * has been called at least once, `then` from then on.
 *
 * For state the game reaches because the app CHANGED it, not because time
 * passed — a sell status that reports sell mode because `sell_stage` entered
 * it. `afterCalls` cannot express that: it counts the status reads themselves,
 * so it models a game that flips on its own schedule, and a fixture where the
 * staging round says "I entered sell mode" while the status keeps answering
 * "browsing" describes a game that cannot exist.
 */
export function afterCommand(command: string, before: unknown, then: unknown, times = 1) {
  return { __mockAfterCommand: command, before, then, times };
}

/**
 * A battle the game PLAYS ON AUTO, once per start: `battle_hud_input` (and so
 * `battle_on_screen`) reads the battle HUD up for the first `polls` reads
 * after each `command` call (`test_battle`, the start), then gone — the
 * battle over. Before the first start, no HUD. A farm run plays battle after
 * battle on auto, and no other sentinel opens and closes the HUD again for
 * each one (`afterCalls` flips once). `turnLimitPause`: the game's own
 * turn-cap pause instead — up after the start until `battle_resume_turn_limit`
 * is called, then gone. A sentinel for the same reason as
 * {@link countOfArg}.
 */
export function hudAfter(command: string, polls = 2, turnLimitPause = false) {
  return { __mockHudAfter: command, polls, turnLimitPause };
}

/**
 * `/artifact-rows` for the ids the call names, each at `level` — what the game
 * reports after an upgrade run re-reads what it changed. Every other field
 * comes from the default vault fixture, so a refreshed card decodes exactly
 * as a synced one does.
 *
 * A sentinel for the same reason as {@link countOfArg}: the reply has to be
 * built from the call's OWN ids, and a function responder never survives
 * `addInitScript`.
 */
export function artifactRowsAt(level: number) {
  // The primary is scaled HERE, not in the page: the fixed-point factor is the
  // SSOT's (`battle.fixedScale`) and the page script gets plain data only.
  return { __mockArtifactRows: level, __mockPrimaryValue: level * 10 * FIXED_SCALE };
}

/** One vault row with fixed made-up stats, of kind (slot) `kindId` — the row
 *  most equip specs build their vault from. */
export function artifactRow(id: number, kindId: number) {
  return {
    id,
    kindId,
    rankId: 5,
    rarityId: 4,
    setKindId: 1,
    level: 16,
    ascendLevel: 0,
    readOnly: false,
    primary: { id: 1, isAbsolute: 1, statValue: 1000, glyphValue: 0, mValue: 0 },
    secondary: [],
  };
}

/** One roster row: level 60, grade 6, unlocked, wearing `artifacts`
 *  (slot → artifact id). */
export function championRow(id: number, typeId: number, artifacts: Record<string, number>) {
  return {
    id,
    typeId,
    level: 60,
    grade: 6,
    marker: 0,
    locked: false,
    inStorage: false,
    inReserve: false,
    artifacts,
  };
}

/**
 * A command that answers with the LENGTH of one of its own array arguments —
 * for the "how many of the things you named did I act on?" replies, whose
 * honest default is "all of them".
 *
 * A sentinel rather than a function responder because `addInitScript`
 * serializes its argument: a function is dropped silently, the command reads
 * as unmocked, and the spec fails on a rejection far from the cause.
 */
export function countOfArg(name: string) {
  return { __mockCountOfArg: name };
}

/**
 * A command whose reply embeds one of its own arguments verbatim — for the
 * "here is what I did with exactly what you named" replies, where the honest
 * default is "all of it". `into` names the reply field the argument fills.
 *
 * A sentinel for the same reason as {@link countOfArg}: `addInitScript`
 * serializes its argument, so a function responder never survives the trip.
 */
export function echoingArg(shape: Record<string, unknown>, arg: string, into: string) {
  return { __mockEchoArg: arg, __mockEchoInto: into, shape };
}

/**
 * The batch equip preview's honest default: one EMPTY plan (nothing to move)
 * per requested target, hero ids echoed from the call — a static shape can't
 * know them. A sentinel for the same reason as {@link countOfArg}.
 */
export function emptyEquipPlans() {
  return { __mockEquipPlans: true };
}

/**
 * The CURRENT stored team shape, empty by default — specs override only what
 * they exercise, so the next model change edits ONE fixture. LIVE shapes
 * only: the Rust store migrates an older document on open, so nothing here
 * (and no spec) feeds a retired shape and expects the UI to tolerate it.
 */
/** A stored TEAM, the way the account store holds one (`Team`,
 *  src/optimizer/model.ts): gear snapshots per member, the optimizer plan,
 *  the filing, the field order and the battle half. `battle` merges over
 *  the default, so a spec states only the field it is about. */
export function makeTeam(overrides: Record<string, unknown> = {}) {
  const { battle, ...rest } = overrides as { battle?: Record<string, unknown> };
  return {
    name: "Crew",
    color: "#d9534f",
    unnamed: false,
    entries: {},
    plan: null,
    group: null,
    order: [],
    battle: {
      place: { t: "clanBoss", boss: "demonLord", difficulty: "UltraNightmare", stageId: 4019021 },
      how: { way: "plan", superRaid: false },
      swap_rules: [],
      lead: null,
      plan: [],
      battleGoal: { during: [], atEnd: [], retry: { max: 2, then: "accept" } },
      ...(battle ?? {}),
    },
    ...rest,
  };
}

/** A team whose members are these hero ids, in field order, each with an
 *  (empty) saved-gear entry — membership is the entry, order the arrangement. */
export function teamOf(heroIds: number[], overrides: Record<string, unknown> = {}) {
  return makeTeam({
    order: heroIds,
    entries: Object.fromEntries(heroIds.map((id) => [String(id), { savedAt: 1, gear: {} }])),
    ...overrides,
  });
}

/** `store_get` with extra champions on the roster beside the fixture's Kael
 *  (60) and Athel (61) — for a surface that has to render more faces than the
 *  default two. */
export function storeWithChampions(extra: { id: number; typeId: number; name: string }[]) {
  const base = storeDump();
  return {
    ...base,
    champions: {
      champions: [
        ...base.champions.champions,
        ...extra.map((c) => champion(c.id, c.typeId, c.name)),
      ],
    },
  };
}

/** `store_get` carrying these teams (id → team), on the default account —
 *  plus any extra champions a team needs beyond the fixture's Kael (60) and
 *  Athel (61). `athelTypeId` is `distinctHeroes()`'s knob. */
export function storeWithTeams(
  teams: Record<string, unknown>,
  opts: {
    athelTypeId?: number;
    champions?: { id: number; typeId: number; name: string }[];
  } = {},
) {
  const base = storeDump(opts.athelTypeId);
  return {
    ...base,
    champions: {
      champions: [
        ...base.champions.champions,
        ...(opts.champions ?? []).map((c) => champion(c.id, c.typeId, c.name)),
      ],
    },
    teams: { order: Object.keys(teams), teams, groups: [] },
  };
}

/**
 * The default account's `store_get` with more pieces on it: each `extra` is
 * a row cloned from the fixture's first piece with the given fields over it
 * (an id at least — an inbox flag, an accessory slot, a set as the spec
 * needs). ONE place knows where the vault sits in the store and what a row
 * looks like, so a fixture change is not a find-and-fix across the specs.
 */
export function storeWithPieces(extra: Record<string, unknown>[]) {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  const arts = (base.artifacts as { artifacts: Record<string, unknown>[] }).artifacts;
  return {
    ...base,
    artifacts: { artifacts: [...arts, ...extra.map((row) => ({ ...arts[0], ...row }))] },
  };
}

/**
 * The default backend: an online bridge on a small, self-consistent account.
 * Specs override individual commands via `mockTauri(page, { overrides })`.
 */
/** The live account every spec sees unless it answers `account_view` itself. */
const ACCOUNT_VIEW = {
  level: 60,
  total_power: 1_234_567,
  has_alliance: true,
  name: "Test Account",
  social_id: "test-social-1",
  alliance_tag: "TST",
};

/** The Shard Tracker page's document (`summons.rs`): the game's own summon
 *  rules as read (game data; Prism Crystals' are that day's
 *  limited summon), made-up counts, no summons seen. */
export const SUMMONS_DOC = {
  counts: {
    Ancient: { Epic: 4, Legendary: 205 },
    Legendary: { Legendary: 3 },
    HeroSummonToken: { Legendary: 30 },
    ParticleSummon: { Mythical: 50 },
  },
  setMs: {},
  // Newest first, as the backend keeps it: an Ancient x2 where Kael came
  // last, and a Mystery x12, more than a card shows (made-up ids).
  history: [
    ...Array.from({ length: 12 }, (_, i) => ({
      atMs: 3,
      kind: "Mystery",
      heroId: 950 - i,
      typeId: 1001,
      rarity: "Common",
      unsure: false,
    })),
    { atMs: 2, kind: "Ancient", heroId: 902, typeId: 1001, rarity: "Rare", unsure: false },
    {
      atMs: 1,
      kind: "Ancient",
      heroId: 901,
      typeId: 1022,
      rarity: "Epic",
      unsure: false,
      took: 17,
    },
  ],
  // 60 Ancient summons seen, 3 of them Epic, and a single Prism one: each
  // has a rate. The other kinds have none.
  seen: { Ancient: 60, HeroSummonToken: 1 },
  hits: { Ancient: { Rare: 57, Epic: 3 }, HeroSummonToken: { Epic: 1 } },
  rules: [
    {
      kind: "Ancient",
      rules: [
        { rarity: "Rare", chance: 0.915 },
        { rarity: "Epic", chance: 0.08, step: 0.02, from: 20 },
        { rarity: "Legendary", chance: 0.005, step: 0.05, from: 200 },
      ],
      gameCounts: false,
      price: 1,
    },
    {
      kind: "Legendary",
      rules: [
        { rarity: "Epic", chance: 0.94 },
        { rarity: "Legendary", chance: 0.06, step: 0.02, from: 12 },
      ],
      gameCounts: false,
      price: 1,
    },
    {
      kind: "Mythical",
      rules: [
        { rarity: "Rare", chance: 0.825 },
        { rarity: "Epic", chance: 0.16 },
        { rarity: "Legendary", chance: 0.01, step: 0.01, from: 75 },
        { rarity: "Mythical", chance: 0.005, step: 0.1, from: 200 },
      ],
      gameCounts: false,
      price: 1,
    },
    {
      kind: "Void",
      rules: [
        { rarity: "Rare", chance: 0.915 },
        { rarity: "Epic", chance: 0.08, step: 0.02, from: 20 },
        { rarity: "Legendary", chance: 0.005, step: 0.05, from: 200 },
      ],
      gameCounts: false,
      price: 1,
    },
    {
      kind: "Mystery",
      rules: [
        { rarity: "Common", chance: 0.742 },
        { rarity: "Uncommon", chance: 0.244 },
        { rarity: "Rare", chance: 0.014 },
      ],
      gameCounts: false,
      price: 1,
    },
    // Prism Crystals (counted by the app) and Cursed Remnants (whose
    // count the game holds).
    {
      kind: "HeroSummonToken",
      rules: [
        { rarity: "Epic", chance: 0.94 },
        { rarity: "Legendary", chance: 0.06, step: 0.04, from: 20 },
      ],
      gameCounts: false,
      price: 10,
    },
    {
      kind: "ParticleSummon",
      rules: [
        { rarity: "Epic", chance: 0.975 },
        { rarity: "Mythical", chance: 0.025, step: 0.01, from: 24 },
      ],
      gameCounts: true,
      price: 100,
    },
  ],
  rulesMs: 1,
  events: [],
};

/** Athel in the default store: a champion of her own beside Kael (1001), by
 *  the game's id rule (SSOT heroIdDivisor = 10). Two rows of ONE kind are two
 *  copies, which the app numbers ("Kael II"). */
export const ATHEL_DISTINCT = 1022;

export const DEFAULT_RESPONSES: Record<string, Responder> = {
  // ---- bridge / app shell -------------------------------------------------
  bridge_health: { state: "online", logged_in: true, scene: "Bastion", port: 42790 },
  accounts_in_game: [],
  account_show: "this_window",
  account_window_open: "other_window",
  account_start: { account_id: "acc-off", name: "Offline Account" },
  account_start_cancel: null,
  window_busy: null,
  other_windows_busy: false,
  // No stage read: the Farm's place picker lists every place.
  stages_won: null,
  // A rank-up the game took.
  champion_rank_up: null,
  champion_brew: null,
  champion_feed: null,
  // No type the mock knows ascends; a spec about ascension answers its own.
  ascend_costs: {},
  // An ascension the game took.
  champion_ascend: null,
  is_dev_build: false,
  module_files: [],
  // A fixed version so the About screen asserts against a known string.
  app_version: "1.2.3",
  // No data of the app's old name on this PC.
  update_check: null,
  take_over_state: { offered: false, available: false, percent: null },
  take_over_start: null,
  take_over_decline: null,
  take_over_finish: null,
  // A fixed core count so the optimizer CPU picker's options are stable.
  cpu_cores: 8,
  // What "auto" resolves to on that machine: every core but one. Answered
  // separately because the backend answers it separately — the rule lives in
  // Rust, so a spec must not be able to pass against a `cores - 1` the UI
  // computed for itself.
  cpu_cores_auto: 7,
  // The fight archive: an empty list, which is what a fresh machine shows
  // before anyone has fought. Where it LIVES is no longer asked separately —
  // it is the backup folder, which `profile_status` already reports.
  fight_archive_list: [],
  // The recorder's in-memory fights, digested — the live fight's side of the
  // seed list. Empty like the archive: a spec that wants a seed row sets both.
  recorder_digests: [],
  fight_archive_open: 0,
  // A past arena battle's fill: no capture, so the battle keeps no builds.
  fight_archive_digest: null,
  // The game's arena log of battles against our defence: none.
  arena_defence_log: { rows: [], defence: [] },
  account_view: ACCOUNT_VIEW,
  resource_snapshot: { Silver: 5_000_000, Energy: 120, Gems: 3_400 },
  resource_ids: {},
  // The inbox holds no energy; a spec that farms past its energy gives it some.
  energy_stock: [],
  // Home's board, live — and as last kept: nothing, as on a fresh machine.
  // A spec about the board before the game connects answers it itself.
  account_board: {
    account: ACCOUNT_VIEW,
    resources: { Silver: 5_000_000, Energy: 120, Gem: 3_400 },
    shards: { Mystery: 12, Ancient: 3, HeroSummonToken: 30 },
    read_ms: 1,
  },
  stored_account_board: null,
  stored_souls: [],
  summons: SUMMONS_DOC,
  summons_set_count: SUMMONS_DOC,
  souls_ticked_in_game: [],
  relic_inventory: { relics: [], stones: [], basalt: [0, 0, 0, 0, 0], starstones: 0 },
  relic_ticked_for_sale: null,
  relic_show_in_game: null,
  relic_leave_sell_mode: null,
  store_relic_plan: null,
  store_save_relic_plan: null,

  // The offline card's two launch controls (Home shows them only when the
  // bridge is offline — override `bridge_health` to reach them). `started` is
  // the wire name `LaunchOutcome::Started` serializes to; spelling it
  // anything else here would make the mock agree with a UI that the real
  // backend does not.
  game_launch: { outcome: "started", seconds: 12 },
  game_attach: { outcome: "attached", seconds: 3 },
  games_open: [],
  // The startup bridge check. `null` note = already current, which is what a
  // spec that is not about bridge installation should see: no extra line.
  bridge_check: { state: "current", note: null, deferred: false },

  get_config: defaultConfig(),
  default_config: defaultConfig(),
  save_config: null,
  // Agent access, as shipped: nothing listens, no token yet, no chat window.
  agent_status: { listening: false, port: 42792, error: null, chatOpen: false, model: null },
  agent_token: "0123456789abcdef0123456789abcdef",
  agent_reply: null,
  agent_reply_chunk: null,
  agent_elicit: { action: "decline" },
  agent_call: { tools: [] },
  agent_set_model: null,
  llm_request: { choices: [{ message: { content: '{"say":"hi"}' } }] },
  game_screenshot: "",
  bridge_inspect: {},
  chat_open: null,
  chat_list: [],
  chat_save: null,
  chat_delete: null,
  chat_new_id: "c0ffee00c0ffee00c0ffee00c0ffee00",
  search_tree_open: null,
  pace_open: null,
  search_tree_save: null,
  search_tree_fights: [],
  search_tree_list: [],
  search_tree_read: null,
  // The native folder/file picker (Settings' two install paths). Null is the
  // real plugin's "user cancelled" — the safe default, since a spec that does
  // not override it never meant to choose a path. Override with a string to
  // pick one.
  pick_path: null,
  // ---- backup & sync ------------------------------------------------------
  // The shipped state: no folder NAMED, which resolves to the app's own data
  // folder rather than to "off". A spec that exercises
  // a synced folder overrides `get_config` (to name one) AND `profile_status`
  // (to say what is in it) — the two together are what the card reads.
  profile_status: {
    dir: "C:\\Users\\test\\AppData\\Roaming\\ruestmeister",
    is_default: true,
    keep_fights: true,
    ok: true,
    detail: null,
    sync_ms: null,
    sync_machine: null,
    incoming: false,
    backups: 0,
    newest_backup_ms: null,
    fights: 0,
    fight_bytes: 0,
  },
  // What the move prompt counts before asking. Zero files = no prompt, which
  // is what a spec that only changes the folder wants.
  profile_folder_size: { files: 0, bytes: 0 },
  profile_move_folder: { moved: 0, bytes: 0, failed: 0, oldRemoved: false },
  profile_apply_fight_setting: "C:\\Users\\test\\AppData\\Roaming\\ruestmeister\\fight-archive",
  profile_drop_fights: 0,
  // False = "a backup was not needed", the quiet answer; `force` makes the
  // real one return true. Specs that assert on the button override this.
  profile_backup: false,
  profile_incoming: null,
  profile_backups: [],
  profile_restore: {
    source: "D:\\Shared\\profile.json.zst",
    written_ms: 1_700_000_000_000,
    machine: "PC-B",
    counts: { deleted: 0, presets: 1, builds: 0, settings: 0, runs: 0, history: 0, snapshots: 1 },
    accounts: 1,
    snapshot: "D:\\Shared\\backups\\pre-restore-2026-08-20T0902.json.zst",
    config_applied: true,
    config_error: null,
  },
  // A file dropped on the window, identified from its envelope. The shipped
  // answer is OUR OWN bundle, since that is the case most drop specs are
  // about; a spec testing the unrecognised path overrides this with
  // `kind: null` and a `detail` to show.
  identify: {
    path: "D:\\Shared\\profile.json.zst",
    name: "profile.json.zst",
    size: 2048,
    kind: "profile-bundle",
    format: 1,
    app_version: "0.1.0",
    detail: null,
  },

  // ---- sharing one team --------------------------------------------------
  // Writing succeeds and says nothing, like the real command.
  team_export: null,
  // What a picked or dropped team file turns out to hold: members by KIND —
  // a foreign file names champions, never an owned copy — so a spec can
  // assert the import resolves them against this account's roster.
  team_import: {
    kind: "team",
    format: 1,
    written_ms: 1_756_000_000_000,
    app_version: "0.1.0",
    name: "Borrowed CB",
    team: {
      name: "Borrowed CB",
      color: "#5b9bd5",
      battle: {
        place: { t: "clanBoss", boss: "demonLord", difficulty: "UltraNightmare", stageId: 4019021 },
        how: { way: "plan", superRaid: false },
        swap_rules: [],
        lead: null,
        plan: [],
        battleGoal: {
          during: [],
          atEnd: [],
          retry: { max: null, then: "accept" },
        },
      },
      members: [{ type_id: 1001, name: "Kael" }],
      // The team's note travels with it (`PortableTeam.note`).
      note: "Borrowed for the clan boss.",
    },
  },
  // The native save dialog. Null is the real plugin's "user cancelled";
  // override with a path to choose one.
  pick_save_path: null,

  // Both install paths resolve, which is the state a spec that is not about
  // path validation wants; override for the not-found cases.
  path_status: {
    game_dir: {
      resolved: "C:\\Games\\Raid",
      ok: true,
      explicit: true,
      detail: null,
      // Where the app LOOKS when the field is empty — the same on every
      // machine, and the half of the readout a user can paste anywhere.
      searched: "%LOCALAPPDATA%\\PlariumPlay\\StandAloneApps\\<app>\\build",
    },
    launcher_exe: {
      resolved: "C:\\Users\\test\\AppData\\Local\\PlariumPlay\\PlariumPlay.exe",
      ok: true,
      explicit: false,
      detail: null,
      searched: "%LOCALAPPDATA%\\PlariumPlay\\PlariumPlay.exe",
    },
  },

  // ---- store / account ----------------------------------------------------
  store_accounts: [
    {
      account_id: "test-social-1",
      label: "Test Account",
      last_sync_ms: 1,
      // 0, so the sync chip reads "not synced yet": counts there would
      // collide with every spec that looks for "N pieces" on a page.
      artifacts: 0,
      champions: 0,
    },
  ],
  store_sync: {
    account_id: "test-social-1",
    label: "Test Account",
    artifacts: 2,
    champions: 2,
    oracle_ok: 2,
    oracle_failed: 0,
    oracle_reused: 0,
    league: "gold",
    last_sync_ms: 1,
    changed: false,
  },
  store_save_ui: null,
  store_save_settings: null,
  store_delete_account: null,
  account_export_preview: {
    account_bytes: 3_000_000,
    arena_bytes: 4_000_000,
    log_bytes: 1_000_000,
    fights: 12,
    fight_bytes: 20_000_000,
  },
  account_export: {
    path: "C:\\Users\\test\\Downloads\\Rüstmeister\\ruestmeister_Test_2026-01-01.zip",
    name: "ruestmeister_Test_2026-01-01.zip",
    bytes: 8_000_000,
  },
  account_file_read: null,
  account_import: null,
  account_files_show: null,
  export_show: null,
  // The optimizer's run history: empty by default; a spec that wants rows
  // overrides `store_history_list` (rows shaped like `StoredHistoryRow`).
  store_history_list: [],
  store_history_add: null,
  store_history_get: null,
  // How many rows actually went. The real store refuses locked ones, so a
  // short answer means "some were pinned meanwhile" and makes the UI re-read;
  // the default therefore has to be "all of them went", not 0, or every spec
  // that removes a row would trip that re-read. A spec proving the refusal
  // overrides this with a smaller number.
  store_history_delete: countOfArg("ids"),
  store_history_set_locked: null,
  store_save_tags: null,
  store_save_gear_stats: null,
  // One piece taken to the target in ONE call — the spend covers every
  // attempt of every level crossed, which is what the backend measures as
  // silver before minus after.
  upgrade_piece: {
    artifactId: 9001,
    levelBefore: 4,
    levelAfter: 12,
    silver: 1200,
    chance: null,
    upgraded: true,
  },
  // The run re-reads what it changed, WHOLE — the level alone cannot redraw a
  // card, since every stat on it scales with the level. Matches the level
  // `upgrade_piece` reports above; a spec that stalls short overrides both.
  artifact_rows: artifactRowsAt(12),
  store_save_teams: null,
  // The pages' own families (routines, the logs, saved filters, farms, food
  // settings): nothing saved yet, so each loads as its decoder's default; a
  // save reads back within the page through the window's family cache
  // (`storeLoadFamily` in src/api.ts), the in-memory store a spec sees. The
  // game's saved PvP teams read empty until a spec gives it some.
  store_load_family: null,
  store_save_family: null,
  store_patch_family: null,
  arena_saved_teams: [],
  // No arena screen is open in the game: Arena stats' Chances keeps the last
  // list read. A spec that opens one answers both with its list.
  arena_shown: false,
  arena_board_shown: null,
  // Opening the arena's screen in the game (the Chances tab's button).
  arena_open: null,
  store_save_optimizer_queue: null,
  // The post-equip refresh answers "did the store come forward" — false by
  // default, which is the path every spec written before it expected: the tag
  // is marked and the next sync reads. A spec about the fast path overrides it.
  store_refresh_after_equip: false,
  // The Farm page's game reads. No forced re-read changes anything; no event
  // runs; the leveling tables are made-up numbers in the game's shape, with no
  // stage read — so a farm's bill stays "cannot count" until a spec names its
  // stage (`levelingNow`).
  champions_refresh: false,
  events_now: [],
  leveling_now: levelingNow([]),
  mastery_scrolls: [],
  held_items: {},
  // The in-game lock: every champion asked for reads as asked afterwards.
  set_hero_locks: [],
  // Exports (a replay video, an optimizer config, a gear preset) — the real
  // command answers with the PATH it wrote and the UI prints that path back, so
  // the default is a plausible one rather than null. Static, not a function of
  // `fileName`: `addInitScript` serializes these, so a function would be
  // dropped silently (see `countOfArg`). A spec that cares about the name
  // asserts it off `readInvokeLog` instead.
  save_export: "C:\\Users\\test\\Downloads\\Rüstmeister\\export.json",
  // Every camera (`ShotButton`) copies through the clipboard plugin.
  "plugin:clipboard-manager|write_image": null,
  // The equip pipeline (optimizer apply, the Presets page, spare-gear fill).
  // Empty plans by default — a spec that wants pieces to move overrides
  // these with steps.
  preview_equip_batch: emptyEquipPlans(),
  execute_equip: { planned: false, route: "bulk", steps: [] },
  // Try-fitting. The default is the happy path — every piece asked for lands
  // on the rack — because the dialog's count line compares `staged` against
  // what was asked; a spec that wants the partial-rack wording overrides this
  // with a shorter list.
  try_fitting: echoingArg(
    {
      heroId: 0,
      staged: [],
      kept: [],
      skipped: [],
      openedCheckroom: true,
      closedPresetManager: false,
    },
    "ids",
    "staged",
  ),
  // Sell staging. Happy path again: every id asked for is ticked in game.
  // Mirror polls `sell_status`; the default says "the gear panel is not
  // even open" — Mirror on reads as "not selling" (single-select, following
  // taps) until a spec says otherwise.
  sell_stage: echoingArg(
    {
      family: "artifacts",
      heroId: 0,
      staged: [],
      unstaged: [],
      skipped: [],
      count: 0,
      priceSilver: 0,
      equippedFilterOn: false,
      enteredSellMode: true,
    },
    "ids",
    "staged",
  ),
  sell_unstage: null,
  // Mirror finding the game in sell mode with nothing selected adopts the
  // game's own ticks; the default game has none.
  sell_adopt: [],
  // Mirror's app → game half outside sell mode: the piece selected here is
  // opened in the game's gear panel. Happy path: the game shows it.
  sell_show: null,
  sell_status: {
    panelOpen: false,
    sellMode: false,
    family: null,
    count: 0,
    priceSilver: 0,
    selectedArtifactId: null,
  },
  // The per-hero re-read the optimizer fires when a champion is selected with
  // the bridge up. Null = "the game told us nothing", which is what a champion
  // the calculators could not read looks like — the stored sheets stand. A
  // spec that wants the fresh-read path overrides this with a capture.
  store_capture_hero: null,

  // ---- corpus lookups (offline in the real app too) -----------------------
  ...distinctHeroes(),
  // Champion-type base sheets, by exact type id. Empty by default: the stage
  // picker asks for whatever a wave fields, and a corpus that knows none of
  // them is the honest "no numbers for this champion" state. A spec that wants
  // the numbers overrides this with the ids it uses.
  hero_stats: {},
  hero_effects: {},
  faction_labels: { DarkElves: "Dark Elves", BannerLords: "Banner Lords" },
  marker_names: { "1": "Build I", "2": "Build II" },
  // No blessing art in tests: an empty join means every blessing icon renders
  // its documented fallback (initials), which is what an unmapped id shows.
  blessing_skills: {},
  // Same for relics — an empty join renders each relic's initials fallback.
  relic_skills: {},
  effect_kinds: [],
  // No game installed: the pictures are the build's own.
  game_pictures: { kinds: {} },
  learned_game_data: { skillSlots: {}, families: {}, affinities: {} },
  // No game names read yet: every surface shows the built-in English. A spec
  // that wants another language passes its own texts (`gameNamesFixture`).
  game_names: {
    status: { lang: null, languages: [], readAtMs: null, reading: null, error: null },
    texts: {},
    skills: {},
    masteryTexts: {},
  },
  game_names_read: { lang: null, languages: [], readAtMs: null, reading: null, error: null },
  artifact_icon_names: {},
  // No LIVE art in tests: every icon the app does not ship renders its
  // documented fallback, which is exactly the state a fresh client (bundle
  // not loaded) shows. Shipped art (the local pack's, asked first by
  // `GameIcon`) still renders here — it is a file, not a bridge answer — so a
  // spec that wants to see a placeholder must use an id nothing ships.
  // `icons` is the batched form — an empty map is "none of these resolved",
  // the same fallback state as a null `icon`.
  icon: null,
  icons: {},

  // ---- optimizer ----------------------------------------------------------
  optimizer_status: {
    running: false,
    accountId: null,
    championId: null,
    startedMs: null,
    evaluated: 0,
    checked: 0,
    best: 0,
    covered: 0,
    phase: null,
    paused: false,
    result: null,
  },
  optimizer_pool_preview: {
    report: {
      owned: 2,
      total: 2,
      perSlot: [],
      dropped: {
        slotDisabled: 0,
        ascensionLocked: 0,
        factionLocked: 0,
        setExcluded: 0,
        setNotRequired: 0,
        ownerExcluded: 0,
        tagProtected: 0,
        mainNotAllowed: 0,
        mainNarrowed: 0,
      },
      droppedPieces: [],
      pieceIds: [9001, 9002],
      fixedPieceIds: [],
    },
    reduction: null,
    verdicts: null,
    combinations: 2,
  },
  optimizer_stat_ceilings: { values: [], ehp: null, ehpLowerBound: false, complete: true },
  optimizer_skill_profile: [],
  // No digest: a run reads its stale band off the vault tag, as one stored
  // before the digest does. A spec that tests the digest path sets one.
  optimizer_input_digest: null,
  // The roster damage column. Kael (60) hits for a plain number, Athel (61)
  // for a PARTIAL one — the "≥" floor is a shape the surfaces have to render,
  // and every other champion has no reading at all, which is the third.
  optimizer_roster_damage: {
    complete: true,
    rows: [
      { championId: 60, damage: 412_500, skillTypeId: 82102, kitIndex: 1, partial: false },
      { championId: 61, damage: 208_140, skillTypeId: 82202, kitIndex: 2, partial: true },
    ],
  },
  // Two mastery grants, so the Scenario tab's effect tables actually render:
  // 500112 (Blade Disciple, a flat rider that is always on) and 500121 (a
  // conditional damage multiplier the scenario does NOT turn on, which is the
  // row shape that prefills Never and carries the long description).
  optimizer_effect_rows: [
    {
      skillId: 500112,
      name: "Blade Disciple",
      description: "Increases ATK by 75.",
      ig: 0,
      dmul: 0,
      rider: 75,
      taken: 0,
      active: true,
      unresolved: [],
      chance: null,
      modeled: true,
    },
    {
      skillId: 500121,
      name: "Single Out",
      description:
        "Increases damage inflicted against targets whose HP is below 40% by 15%. A deliberately long line, so the wrapping cell has something to wrap.",
      ig: 0,
      dmul: 0.15,
      rider: 0,
      taken: 0,
      active: false,
      unresolved: [],
      chance: null,
      modeled: true,
    },
    // Kael's worn relic's grant (Unholy Grail = relic 1 → skill 3000000),
    // read at skill level 3 (her relic is level 9). What each level adds
    // is the corpus's own text (relics.json `skillLevels`), not a row field.
    {
      skillId: 3000000,
      name: "Unholy Grail",
      description: "Wearer deals 2% more damage if under any debuffs.",
      ig: 0,
      dmul: 0.04,
      rider: 0,
      taken: 0,
      active: true,
      unresolved: [],
      chance: null,
      modeled: true,
    },
    // A blessing grant (600xxx) — the fixture champion wears no blessing,
    // so the row belongs to whichever blessing a spec picks.
    {
      skillId: 600010,
      name: "Phantom Touch",
      description: "Has a chance of placing a debuff on the target.",
      ig: 0,
      dmul: 0.02,
      rider: 0,
      taken: 0,
      active: true,
      unresolved: [],
      chance: null,
      modeled: true,
    },
    // A grant that scales on a counter the Scenario cannot set (Diabolical
    // Dice: +3% damage per turn of cooldown left on the enemy's skills) —
    // read PER UNIT, inactive.
    {
      skillId: 3000086,
      name: "Diabolical Dice",
      description:
        "Wearer also deals 3% more damage for each turn of cooldown remaining on all enemy skills.",
      ig: 0,
      dmul: 0.03,
      rider: 0,
      taken: 0,
      active: false,
      unresolved: ["relationTargetCooldownsSum"],
      chance: null,
      modeled: true,
      perUnit: ["relationTargetCooldownsSum"],
    },
  ],
  optimizer_set_ignore_def: {},
  optimizer_sell_candidates: { configs: 0, candidates: [], neverSell: [] },
  // The embedded creator's file. A real path here would make the page frame
  // 14 MB of someone else's app inside every spec run; specs that care assert
  // on the iframe's src, so a stand-in path is what they want.
  sfc_frame: {
    path: "C:\\ruestmeister\\resources\\SellfileCreator.html",
    playerId: "um42",
    playerName: "Test Account",
    endpoint: "ws://localhost:8080/",
    clientName: "Rüstmeister",
    // Mirrors the shipped default ([sfc] simple = true).
    simple: true,
  },
  // Clearing the creator's own stored data. The default answers as a creator
  // that HAD something to clear, since that is the path the Settings row
  // reports as done; specs that want the other two outcomes (nothing stored,
  // or the frame never opened) override `removed` and `framed`.
  sfc_reset: { removed: 3, framed: true },
  // What the last uploaded sellfile says about each piece. NULL by default:
  // the creator has uploaded nothing in a fresh session, which is what hides
  // the gear screen's SFC toggles. Specs that want them override this.
  sfc_verdicts: null,
  // A sale the game took whole: every id asked for is gone.
  execute_sell: echoingArg({ sold: [], skipped: [] }, "ids", "sold"),
  // The engine's improvement chance per piece id — read only while the Gear
  // page shows, filters or sorts by it. Null = no sellfile.
  sfc_improvement_chances: null,
  // The gear feed the app serves from boot (no start command any more).
  sfc_feed: {
    listening: true,
    enabled: true,
    boundPort: 8080,
    port: 8080,
    endpoint: "ws://localhost:8080/",
  },
  optimizer_cancel: null,
  // Re-deriving a run's builds on the toggled form's sheet. The default
  // answers as a champion WITHOUT that form's capture does (an error), which
  // leaves the run's own numbers on screen — specs that want the re-derived
  // table override this with `{ builds, currentDamage }`.
  optimizer_retotal_builds: fails(JSON.stringify({ key: BACKEND_MSG.OPT_NO_ALT_CAPTURE })),
  // Re-scoring the reference row against a finished run's own divisors. The
  // default REFUSES, the way `optimizer_retotal_builds` above does: a spec
  // that has not opted in keeps the run's stored score on screen, which is
  // what every spec written before the re-score existed expects. One that
  // wants the row re-derived overrides this with a number.
  optimizer_score_worn: fails(JSON.stringify({ key: BACKEND_MSG.OPT_NO_CAPTURE })),

  // ---- battle / recorder --------------------------------------------------
  battle_state: {
    in_battle: false,
    current_round: 0,
    current_turn: 0,
    active_hero_id: -1,
    active_hero_owner_id: 0,
    teams: [],
  },
  // Chimera-only, so empty is the ordinary answer for every other fight.
  battle_trials: [],
  // No fight running: the icon retry and the background sync both consult
  // this, and both are meant to behave normally outside combat.
  in_battle: false,
  recorder_fights: [],
  recorder_timeline: [],
  recorder_decisions: {},
  recorder_history: [],
  // The runner writes the team and the plan's lines onto the fight being
  // recorded. Answers whether the tag LANDED — `false` means no fight is
  // open yet and the runner tries again — so the default is `true`, the
  // recorder having a fight to write on. It MUST be listed either way: the
  // call is fire-and-forget, so an unmocked rejection would be swallowed
  // silently and a broken tag would look like a passing spec.
  recorder_tag: true,
  // A quick battle's and a background run's use of its team (`usage.rs`);
  // fire-and-forget, so listed for the same reason as `recorder_tag`.
  usage_record_unrecorded: null,
  usage_settle_run: null,
  // Corpus text for skill icons' hover plates; empty = names only.
  skill_texts: {},
  // A champion's kit, for the hover plates the stage picker hangs off an
  // enemy portrait. Empty = the hover renders nothing, which is exactly what
  // a champion the corpus has no kit for must do; the spec that covers the
  // plates overrides this.
  hero_kit: [],
  // What a stage's champions SPAWN mid-fight (a boss's adds). Empty = the
  // stage is exactly its line-up, which is every stage but the summoning
  // bosses; the spec that covers adds overrides this.
  hero_summons: {},
  // Stages whose server-baked enemy tuning has been observed in a real fight.
  // Empty by default, which is the state of a fresh install AND the state that
  // makes the pickers say "own stats · fight not measured"; the spec that
  // covers a capture overrides this.
  stage_tuning: {},
  // The half-auto turn driver: HUD state, then one action per turn. Idle by
  // default (no battle) — specs that drive a fight override these.
  battle_hud_input: { open: false, waiting: false, auto: false },
  battle_result_up: true,
  // Stopping a play-ahead: nothing runs under the mock, so nothing to stop.
  shadow_stop: null,
  // The stepped shadow: a spec that pre-plays by the plan scripts these.
  shadow_open: fails("no shadow under the mock"),
  shadow_advance: fails("no shadow under the mock"),
  shadow_close: null,
  // A plan pre-played asks the numbers where the session stands: none
  // under the mock, so the formula's answer stands.
  shadow_session_estimates: [],
  // BEST's tries and what the board model learns from: none under the mock.
  shadow_moves: [],
  shadow_replies: [],
  // The BEST line marks a point, tries each move from it and comes back:
  // a spec scripting `shadow_advance` gets the rest for free.
  shadow_mark: 1,
  shadow_unmark: null,
  shadow_restore: null,
  shadow_board: null,
  board_observations: [],
  battle_flick_auto: {
    acted: true,
    turnsBefore: 0,
    turnsAfter: 1,
    manualRestored: true,
    detail: "auto played one turn",
  },
  battle_resume_turn_limit: false,
  battle_give_up: { ended: true },

  // ---- playing a fight ----------------------------------------------------
  // Play's first steps when no fight is running: the place opens, and the
  // champion picker is there at once.
  open_place: { key: "backend.openArena" },
  // An at-end `retry` RE-ENTERS through this rather than reopening the place:
  // the finish dialog is still up when a fight ends and navigation happens
  // behind it. Answering `started` means the fight is already running, so the
  // run joins it instead of waiting for a picker.
  restart_place: { started: true, detail: { key: "backend.restartFromResult" } },
  // The goal's accept verdict: false = nothing to press, as at a dungeon
  // (paid at the start). A clan-boss spec answers true.
  accept_result: false,
  // No price read by default, so no run is ever stopped short of energy; a
  // spec about the cost row or the out-of limit sets one.
  place_cost: null,
  // No picker price by default either; a spec about the game's own price
  // sets one ({ sprite, amount } rows).
  picker_price: null,
  // STOP: the battle given up and its result screen left without accepting.
  stop_battle: true,
  // The Demon Lord's Stop: the game closed and started again.
  game_restart: { outcome: "started", seconds: 12 },
  picker_open: true,
  // Nobody has fought the Hydra this rotation.
  hydra_used_heroes: [],
  // ...so the Hydra refuses nobody.
  hydra_refusal: null,
  // FIELDING a squad on that picker answers as the game would: what it holds
  // afterwards, which the caller reads back rather than assuming. Echoes an
  // empty squad by default — a spec that cares asserts the CALL, through the
  // invoke log, not this.
  picker_select: { dialog: "[DV] DungeonHeroesSelectionDialog", heroIds: [], missing: [] },
  // No picker squad by default: the live-squad row is an extra offer, and a
  // spec that does not ask about it must see the menu it always saw.
  picker_squad: null,
  // …and no stage behind it. A spec that sets `picker_squad` without this
  // would leave the Battle page's area-bonus column reading an unmocked
  // command, so the default is stated rather than left to chance.
  picker_stage: null,
  // …and no Saved Team selected on it.
  picker_presets: null,
  // Loading saved teams onto the picker answers the squad it then holds.
  picker_select_presets: [],
  // …and no boxes read off it: the team in the game keeps its default
  // switches unless a spec says what the game shows.
  picker_switches: null,
  test_battle: {
    dialog: "[DV] DungeonHeroesSelectionDialog",
    heroIds: [1, 2, 3, 4, 5],
    missing: [],
  },
  roster: [],
};

/** Made-up event point rules in the game's shape — every condition name is
 *  the SSOT's (`leveling.events`), the points are invented. A Champion
 *  Training-like table: level-ups by the rank they happen at, rank-ups by the
 *  rank reached. */
export function trainingRules() {
  const e = gameSurface.leveling.events;
  const hero = (action: string, grade: number, points: number) => ({
    action,
    points,
    conditions: {
      [e.heroRuleField]: { [e.heroGradeField]: `${gameSurface.leveling.gradePrefix}${grade}` },
    },
  });
  return [1, 2, 3, 4, 5, 6].flatMap((g) => [
    hero(e.levelUpAction, g, g),
    ...(g > 1 ? [hero(e.rankUpAction, g, 10 * g)] : []),
  ]);
}

/** A Dungeon Divers-like table: points per battle won in one made-up
 *  dungeon, by stage range. */
export function dungeonRules(region: string) {
  const e = gameSurface.leveling.events;
  const at = (min: number, max: number, points: number) => ({
    action: e.dungeonBattleAction,
    points,
    conditions: {
      [e.dungeonRuleField]: {
        [e.dungeonRegionField]: region,
        [e.dungeonMinField]: min,
        [e.dungeonMaxField]: max,
      },
    },
  });
  return [at(1, 10, 5), at(11, 25, 12)];
}

/** `leveling_now` in the game's shape with MADE-UP numbers: XP per level
 *  rising with rank and level, rank-up materials and silver per rank reached,
 *  a few chickens and brews, no XP Boost; `stages` as the spec gives them. */
export function levelingNow(
  stages: {
    stageId: number;
    heroXp: number;
    teamSize: number;
    energy: number;
    drops?: unknown;
  }[],
) {
  const ranks = [1, 2, 3, 4, 5, 6];
  return {
    xpPerLevel: Object.fromEntries(
      ranks.map((r) => [r, Array.from({ length: r * 10 - 1 }, (_, i) => 100 * r * (i + 1))]),
    ),
    rankMaterials: Object.fromEntries(ranks.slice(1).map((r) => [r, r - 1])),
    rankSilver: Object.fromEntries(ranks.slice(1).map((r) => [r, 1000 * r])),
    foodXp: Object.fromEntries(ranks.map((r) => [r, Array(r * 10).fill(1000 * r)])),
    foodSilver: Object.fromEntries(ranks.map((r) => [r, 500 * r])),
    stages,
    chickens: { 2: 1, 3: 0, 4: 0, 5: 0 },
    brews: { Magic: 3, Force: 0, Spirit: 1, Void: 0 },
    brewXp: { xp: 12_500, ownAffinity: 18_750, silver: 7_000 },
    xpBarrels: 0,
    barrelSilver: 500_000,
    silver: 50_000_000,
    xpBoost: null,
    passXpBoost: null,
    fusions: [],
    guardians: [],
  };
}

/** The app's AppConfig shape (mirrors Rust `Config::default()`). */
/** The shipped config a spec starts from — exported so a spec proving how an
 *  OLD config resolves can build one by spreading this and replacing the parts
 *  that were stored differently back then. */
export function defaultConfigForTest() {
  return defaultConfig();
}

function defaultConfig() {
  return {
    paths: { game_dir: "C:\\Games\\Raid", launcher_exe: "", bundle_dir: "" },
    launch: { mode: "inject", autostart: false },
    ports: { bridge: 42790, sfc: 42791, agent: 42792 },
    recorder: { max_fights: 20, max_arena_fights: 20, max_archive_mb: 2048, usage_keep_days: 28 },
    selection: { grace_seconds: 4 },
    // No time between battles: every run waits it, start to start, and a
    // spec about the wait sets its own (`farm-run.spec.ts`).
    battles: { gap_seconds: 0 },
    // threads: 0 = auto (every core), the shipped default.
    optimizer: {
      results_shown: 25,
      auto_finish: true,
      converge_seconds: 30,
      threads: 0,
      history_runs: 1000,
      unnamed_teams_kept: 10,
    },
    // The attacker eHP is displayed against outside the optimizer. 0 is the
    // shipped default — the "no assumption" reading every stat table used
    // before the setting existed.
    // The two chances the enemy brackets are quoted at — 95% landing, 90%
    // resisting, the shipped pair (the curve is not symmetric).
    stats: {
      assumed_ignore_def: 0,
      debuff_land_chance: 0.95,
      debuff_resist_chance: 0.9,
      spare_soul_days: DEFAULT_SPARE_SOUL_DAYS,
    },
    arena: {
      fade_days: 21,
      learn_from_days: 0,
      regear_pct: DEFAULT_ARENA_REGEAR_PCT,
      meta_changed_on: DEFAULT_ARENA_META_CHANGED_ON,
      meta_share_pct: DEFAULT_ARENA_META_SHARE_PCT,
      count_test_battles: false,
    },
    battle_model: {
      fade_days: 0,
      learn_from_days: 0,
      weights: {},
      pve_budget_ms: 3000,
      // None of the user's own: Best move plays by the shipped default
      // preset (`src/bestSetups.ts`).
      setups: [],
      setup: "",
      hidden_setups: [],
      trees: { record: false, deeper: false },
    },
    // What the Enemy card starts at, like the shipped default: an endgame
    // arena defender wearing a Lethal set — the shipped "Squishy" target, by
    // name AND by numbers, which is what lets a fresh account's card and Stats
    // column name the fight rather than reading "Custom enemy".
    enemy: {
      default_enemy: "squishy",
      hp: 140000,
      def: 4500,
      atk: 5000,
      // The target's own three, matching the shipped Squishy — the column
      // names a preset by its NUMBERS, so a mock missing these would read
      // "Custom enemy" on a fresh account.
      spd: 250,
      res: 600,
      acc: 400,
      level: 60,
      kind: "pvp",
      ignore_def: 0.25,
    },
    // The ONE list of named enemies — numbers enemies and starred fights
    // alike. EMPTY on purpose: the user has touched none of them, and the
    // three built-in ones are merged in on read (`namedEnemies`). A stored
    // entry only appears once one is renamed, hidden, made or starred.
    enemies: [],
    roster: {
      show_collection: true,
      show_vault: true,
      show_reserve: false,
      tell_copies: true,
      view_champions: "table",
      view_picker: "grid",
      view_teams: "card",
    },
    // One family at a time, like the shipped default: a spec that wants the
    // two shown together turns it off via an override.
    // ...and the sellfile verdict shows, like the shipped default. It only
    // reaches the filter once a sellfile has actually been answered for, so
    // the specs that upload none see the toggles untouched.
    gear: { family_exclusive: true, show_sfc_verdict: true, guard_team_gear: true },
    // The nav stands still, like the shipped default: a spec that wants the
    // auto-hiding shell turns it on via an override, so every other spec sees
    // the standard sidebar. Its resources are ON here, unlike the shipped
    // default (off), so the rail's resource specs need no
    // override of their own.
    nav: { autohide: "never", resources: true, hidden_resources: [] },
    appearance: { theme: "navy", color_blind: "normal", clock: "language", numbers: "language" },
    // Deliberately NOT the shipped default, which offers the page (`embed`
    // ships true). A spec fixture answers what a spec needs, and what the
    // suite needs is a sidebar with no creator in it: the specs that want
    // the page turn it on via an override, and `config-read-fallback` proves
    // the fallback reached the app by watching that entry APPEAR — which
    // only works while the mock's own answer lacks it.
    // `serve` ships ON — the feed listens from boot unless opted out.
    sfc: { embed: false, serve: true, simple: true, autostart: false, outside: false },
    // No folder NAMED, like the shipped default — which resolves to the app's
    // own data folder, not to "off". A spec that wants a synced folder sets
    // `dir` through an override.
    profile: {
      dir: "",
      auto_backup: true,
      auto_restore: "prompt",
      backup_cooldown_minutes: 15,
      keep_fights: true,
    },
    // Off, like the shipped default: no socket, no token yet, no chat window.
    agent: {
      enabled: false,
      ai_chat: false,
      token: "",
      allow_write: false,
      allow_game: false,
      allow_bridge_inspect: false,
      api_url: "",
      api_key: "",
      api_model: "",
      api_context: 32768,
    },
    // The About box has already been read at THIS build — deliberately not
    // the shipped state, which is empty and opens the box by itself. A spec
    // fixture answers what a spec needs, and what the suite needs is an app
    // that opens on the page it was asked for: an empty string here would
    // put the About dialog over the first screen of every other spec. The
    // ones that test the box opening by itself override it (and it must stay
    // the version `app_version` answers, or every start reads as an update).
    about: { seen_version: "1.2.3" },
    updates: { check: true, skipped: "" },
  };
}

export function heroRow(
  id: number,
  name: string,
  faction: string,
  affinity: string,
  rarity: string,
  /** Her role — Attack unless a spec says otherwise. */
  role = "Attack",
) {
  return {
    id,
    name,
    shortName: name,
    affinity,
    faction,
    rarity,
    role,
    topTypeId: id,
    collectible: true,
  };
}

/** The move list's OPENING row — the board before anyone acted, which the
 *  recorder yields for any fight with a recorded turn. A fixture that lists
 *  a turn lists at least this row: the Battle page opens a board by ROW. */
export function openingRow() {
  return {
    index: 0,
    turn: null,
    round: 1,
    actorTypeId: 0,
    actorName: null,
    actorIsPlayer: false,
    actorId: 0,
    actorOwnerId: 0,
    skillTypeId: 0,
    actorKit: [],
    targetName: null,
    targetTypeId: 0,
    skipped: false,
    deltas: [],
    credits: [],
    applied: [],
    expired: [],
    deaths: [],
  };
}

/** The two default champions' store and corpus, made anew: what
 *  `DEFAULT_RESPONSES` holds, for a spec that changes one of them. */
export function distinctHeroes(): Record<string, Responder> {
  return {
    store_get: storeDump(),
    hero_search: [
      heroRow(1001, "Kael", "Dark Elves", "magic", "rare"),
      heroRow(ATHEL_DISTINCT, "Athel", "Banner Lords", "force", "rare"),
    ],
  };
}

/**
 * A two-champion, two-piece account. Small on purpose: enough for tables,
 * selection, filters and the optimizer's empty states, small enough to read
 * in a failure message.
 */
function storeDump() {
  return {
    accountId: "test-social-1",
    label: "Test Account",
    lastSyncMs: 1,
    artifacts: {
      artifacts: [artifact(9001, 1, 1, 60), artifact(9002, 2, 1, 61)],
    },
    champions: {
      // Kael wears one (relic type 1 = Unholy Grail), Athel none — so both
      // the filled and the empty identity cell are covered.
      champions: [
        champion(60, 1001, "Kael", { typeId: 1, level: 9, rank: "Rank3", activated: true }),
        champion(61, ATHEL_DISTINCT, "Athel"),
      ],
    },
    bonuses: {},
    tags: null,
    teams: null,
    optimizerQueue: null,
    ui: null,
    builds: [],
    settings: {},
    presets: [],
    runs: {},
    familyMs: { artifacts: 1, champions: 1, bonuses: 1 },
  };
}

/**
 * A saved-config row as the store returns it (see `StoredPreset`). The place
 * fields live in the opaque payload, so a spec sets them the way the app does.
 *
 * `settings` is merged through the app's own decoder, so a spec passes only
 * what it cares about — `{ pool: { level16: true } }` for a theorycrafted one.
 */
export function presetRow(
  id: string,
  name: string,
  opts: {
    hidden?: boolean;
    order?: number;
    settings?: Record<string, unknown>;
    /** Panel-scoped rows carry a scope + slice instead of settings + run. */
    scope?: string;
    slice?: Record<string, unknown>;
  } = {},
) {
  return {
    id,
    name,
    championId: null,
    preset: {
      championName: null,
      settings: opts.settings ?? {},
      run: null,
      ...(opts.scope ? { scope: opts.scope, slice: opts.slice ?? {} } : {}),
      hidden: opts.hidden ?? false,
      order: opts.order ?? 0,
      updatedMs: 1,
    },
    updatedMs: 1,
  };
}

/**
 * One vault row in the shape the DECODER actually reads (`decodeAccount`):
 * `kindId` / `rankId` / `rarityId` / `primary`, i.e. the game's own ArtifactLog
 * wire names.
 *
 * This used to invent `slotTypeId` / `rankTypeId` / `primaryBonus`, which the
 * decoder ignores — so every fixture piece silently decoded with
 * `slot: undefined`, and any spec whose behaviour depended on the SLOT could
 * pass while being meaningless (found via a scope-mode grouping
 * that keyed on set+slot and saw `set:undefined` for everything).
 */
function artifact(id: number, slot: number, setKindId: number, heroId: number) {
  return {
    id,
    kindId: slot,
    setKindId,
    rankId: 5,
    rarityId: 4,
    level: 16,
    ascendLevel: 0,
    requiredFraction: 0,
    readOnly: false,
    heroId,
    isActivated: true,
    primary: { id: 1, isAbsolute: 1, level: 0, statValue: 1000, mValue: 0, glyphValue: 0 },
    secondary: [],
  };
}

function champion(
  id: number,
  typeId: number,
  name: string,
  // The worn relic, in the bridge's own shape (`relic.typeId` joins
  // relics.json). Optional because MOST champions own none — a fixture where
  // everyone wears one would never exercise the empty cell.
  relic?: { typeId: number; level: number; rank: string; activated: boolean },
) {
  return {
    id,
    typeId,
    name,
    level: 60,
    grade: 6,
    // Legendary (HeroRarity 5) — what an awakening rank is worth is by rarity.
    rarity: 5,
    ascendLevel: 5,
    empowerLevel: 0,
    blessingGrade: 0,
    marker: 0,
    inStorage: false,
    inReserve: false,
    locked: false,
    artifacts: [],
    ...(relic ? { relic } : {}),
    // Her booked skill levels, in the bridge's shape — A1 short of its top,
    // so the Max booked switch has something to be a theorycraft about.
    skills: [
      { typeId: typeId * 100 + 1, level: 2 },
      { typeId: typeId * 100 + 2, level: 5 },
    ],
  };
}

/**
 * Installs the fake backend on `page`. MUST be called before `page.goto()` —
 * it runs as an init script, so it is in place before any app module executes
 * (importing `@tauri-apps/api` at module scope would otherwise throw).
 *
 * `overrides` replaces individual commands; `onInvoke` records every call so a
 * spec can assert what the UI asked the backend for (and, importantly, what it
 * did NOT ask — the read-only rule). `window` is the label of the window the
 * page is in.
 */
export async function mockTauri(
  page: Page,
  options: { overrides?: Record<string, Responder>; window?: string } = {},
): Promise<void> {
  const responses = { ...DEFAULT_RESPONSES, ...options.overrides };

  await page.addInitScript(
    ({ canned, label }: { canned: Record<string, unknown>; label: string }) => {
      // Every invoke the page makes, in order — read via `readInvokeLog(page)`.
      const log: InvokeCall[] = [];
      const mockWindow = window as unknown as MockWindow;
      mockWindow.__invokeLog = log;

      // How often each command has been called — counted for EVERY command as
      // it arrives (below), so a mocked answer can change the way the game's
      // own does: `afterCalls` reads its own command's tally, `afterCommand`
      // reads another command's.
      const callCounts: Record<string, number> = {};
      // What the whole-family saves wrote, by store family — read back only
      // by a `learns(...)` store_get.
      const learned: Record<string, unknown> = {};
      let savedConfig: unknown;
      const LEARNED_FAMILIES: Record<string, [family: string, arg: string]> = {
        store_save_teams: ["teams", "teams"],
        store_save_tags: ["tags", "tags"],
        store_save_gear_stats: ["gearStats", "stats"],
        store_save_optimizer_queue: ["optimizerQueue", "queue"],
        store_save_ui: ["ui", "ui"],
      };

      // Per event name, its live listeners by the event id `listen` handed
      // back — the id `unlisten` names again when an effect cleans up.
      const listeners = new Map<string, Map<number, (event: unknown) => void>>();

      // Tauri's real transformCallback stores the function on window under a
      // generated numeric id and hands the ID to Rust; `unlisten` later looks
      // the id back up. Returning the function itself (the obvious shortcut)
      // breaks that lookup — hence the id table.
      let nextCallbackId = 1;
      const callbacks = new Map<number, (arg: unknown) => void>();

      // The event plugin keeps its own listener registry on a SECOND global and
      // calls into it from unlisten — without this, every effect cleanup that
      // drops a listener throws "cannot read properties of undefined".
      (
        window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: unknown }
      ).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener(event: string, eventId: number) {
          listeners.get(event)?.delete(eventId);
        },
      };

      (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
        // `getCurrentWindow()` reads metadata.currentWindow.label synchronously
        // at import time — the app's very first Tauri touch.
        metadata: {
          currentWindow: { label },
          currentWebview: { windowLabel: label, label },
        },
        // `convertFileSrc()` — the asset-protocol URL builder. WebView2 serves
        // these off http://asset.localhost; a spec only ever asserts that the
        // frame points at the file it was given, never fetches it.
        convertFileSrc(filePath: string, protocol = "asset") {
          return `http://${protocol}.localhost/${encodeURIComponent(filePath)}`;
        },
        transformCallback(callback: (arg: unknown) => void) {
          const id = nextCallbackId++;
          callbacks.set(id, callback);
          // The real runtime exposes it here and deletes it on unregister.
          (window as unknown as Record<string, unknown>)[`_${id}`] = callback;
          return id;
        },
        unregisterCallback(id: number) {
          callbacks.delete(id);
          delete (window as unknown as Record<string, unknown>)[`_${id}`];
        },
        invoke(command: string, args: Record<string, unknown> = {}) {
          // `battle_on_screen` is the cheap half of `battle_hud_input`: unless a
          // spec answers it on its own, it answers from the HUD mock, so a spec
          // that stages a battle once (and counts its HUD reads) stages both.
          // `match_on_screen` (a battle, or a Live Arena search or draft)
          // answers as `battle_on_screen` unless a spec stages it.
          if (command === "match_on_screen" && !(command in canned))
            return (
              window as unknown as {
                __TAURI_INTERNALS__: { invoke: (c: string) => Promise<boolean> };
              }
            ).__TAURI_INTERNALS__.invoke("battle_on_screen");
          if (command === "battle_on_screen" && !(command in canned)) {
            const internals = (
              window as unknown as {
                __TAURI_INTERNALS__: { invoke: (c: string) => Promise<{ open?: boolean } | null> };
              }
            ).__TAURI_INTERNALS__;
            return internals.invoke("battle_hud_input").then((h) => h?.open === true);
          }
          // SNAPSHOT the args, never alias them. The app hands some commands a
          // live object it goes on mutating (`store_save_optimizer_queue` gets
          // `queueSession.queue` itself), so a log of references answers every
          // question about write history with the FINAL state — a spec asking
          // "what did that press write?" silently reads what the run wrote
          // three steps later. structuredClone falls back to the reference for
          // the few args carrying functions (the event plumbing below), which
          // are the ones no spec inspects.
          let logged = args;
          try {
            logged = structuredClone(args);
          } catch {
            // not cloneable (callbacks) — the reference is fine for these
          }
          log.push({ command, args: logged });
          callCounts[command] = (callCounts[command] ?? 0) + 1;
          // A saved config is what the next read answers.
          if (command === "save_config") savedConfig = logged.config;
          if (command === "get_config" && savedConfig) return Promise.resolve(savedConfig);
          const family = LEARNED_FAMILIES[command];
          if (family) learned[family[0]] = logged[family[1]];

          // `execute_equip_batch` answers through `execute_equip`, one target
          // at a time, unless a spec answers it on its own: a spec that stages
          // a champion's equip (a slow one, a refusal) stages the batch with
          // it, and every target shows in the log as its own `execute_equip`.
          if (command === "execute_equip_batch" && !(command in canned)) {
            const one = (
              window as unknown as {
                __TAURI_INTERNALS__: {
                  invoke: (c: string, a: Record<string, unknown>) => Promise<unknown>;
                };
              }
            ).__TAURI_INTERNALS__.invoke;
            const targets = (args.targets as { heroId: number; ids: number[] }[] | undefined) ?? [];
            return (async () => {
              const rows: unknown[] = [];
              for (const { heroId, ids } of targets) {
                try {
                  rows.push({
                    heroId,
                    outcome: await one("execute_equip", { account: args.account, heroId, ids }),
                    error: null,
                  });
                } catch (e) {
                  rows.push({ heroId, outcome: null, error: String(e) });
                }
              }
              return rows;
            })();
          }

          // Event plumbing rides on invoke in Tauri v2. `handler` arrives as the
          // id produced by transformCallback above.
          if (command === "plugin:event|listen") {
            const eventName = args.event as string;
            const handler = callbacks.get(args.handler as number);
            const eventId = nextCallbackId++;
            if (handler) {
              const forEvent = listeners.get(eventName) ?? new Map();
              forEvent.set(eventId, handler);
              listeners.set(eventName, forEvent);
            }
            return Promise.resolve(eventId);
          }
          if (command === "plugin:event|unlisten") return Promise.resolve();
          // The log plugin is fire-and-forget (main.tsx mirrors console into it).
          if (command.startsWith("plugin:log|")) return Promise.resolve();
          // Window/webview calls. `getCurrentWindow().onFocusChanged` reaches
          // here; the theme query wants an object, not a bare boolean, so each
          // is answered with the shape its caller destructures.
          if (command.startsWith("plugin:window|") || command.startsWith("plugin:webview|")) {
            if (/theme/i.test(command)) return Promise.resolve("dark");
            return Promise.resolve(null);
          }

          if (!(command in canned)) {
            // Loud on purpose: a silent undefined here surfaces later as an
            // unrelated render error, with nothing pointing at the real cause.
            return Promise.reject(
              new Error(
                `[tauri-mock] no canned response for "${command}" — add it to DEFAULT_RESPONSES`,
              ),
            );
          }
          let value = canned[command];
          // The sentinels that CHOOSE a reply (`afterCalls`, `afterCommand`)
          // nest: the branch they pick may itself be a sentinel — a `byArg`
          // table that becomes another table once the next fight is up.
          for (;;) {
            // Answer one way, then another — state the game reaches on its own
            // while the UI polls for it.
            const after = value as {
              __mockAfterCalls?: number;
              first: unknown;
              then: unknown;
            } | null;
            if (typeof after?.__mockAfterCalls === "number") {
              value = callCounts[command] > after.__mockAfterCalls ? after.then : after.first;
              continue;
            }
            // One reply until another command has run `times` times, another
            // from then on — state the app itself brought about. Every
            // command is tallied on arrival, whether or not it is mocked with
            // a sentinel of its own, so this is a lookup, not a scan of a log
            // that grows for as long as the spec polls.
            const afterCmd = (value as { __mockAfterCommand?: string } | null)?.__mockAfterCommand;
            if (typeof afterCmd === "string") {
              const spec = value as { before: unknown; then: unknown; times?: number };
              value = (callCounts[afterCmd] ?? 0) >= (spec.times ?? 1) ? spec.then : spec.before;
              continue;
            }
            break;
          }
          // A PAGE when one is asked for, the way the archive answers
          // (`offset` / `limit`): a list that reads a page at a time would
          // otherwise be handed the whole canned list on every page.
          if (Array.isArray(value) && typeof args.offset === "number") {
            const limit = typeof args.limit === "number" ? args.limit : Infinity;
            value = value.slice(args.offset, args.offset + limit);
          }
          // The LEARNS sentinel: the dump, with every family a whole-family
          // save has since rewritten — see `learns`.
          if ((value as { __mockLearns?: boolean } | null)?.__mockLearns) {
            const base = (value as { value: Record<string, unknown> }).value;
            return Promise.resolve({ ...base, ...learned });
          }
          // The FAILS sentinel: reject, the way a Rust command's Err arrives —
          // for the paths whose whole job is reporting what went wrong.
          const failure = (value as { __mockError?: string } | null)?.__mockError;
          if (typeof failure === "string") return Promise.reject(failure);
          // The ADVANCES-PER-CALL sentinel: one row per call of THIS command,
          // holding at the last — the live snapshot of a fight in progress.
          // A row wrapped in `slow` answers late, as a slow call would.
          if ((value as { __mockAdvancesPerCall?: boolean } | null)?.__mockAdvancesPerCall) {
            const rows = (value as { rows: unknown[] }).rows;
            // Tallied on arrival, so the first call reads 1 -> row 0.
            const at = rows[Math.min(rows.length - 1, (callCounts[command] ?? 1) - 1)];
            const ms = (at as { __mockSlowMs?: number } | null)?.__mockSlowMs;
            return typeof ms === "number"
              ? new Promise((resolve) => {
                  setTimeout(() => resolve((at as { value: unknown }).value), ms);
                })
              : Promise.resolve(at);
          }
          // The GROWS-PER-CALL sentinel: a list that lengthens as another
          // command is polled — the recorder's view of a fight still running.
          const grows = (value as { __mockGrowsPerCall?: string } | null)?.__mockGrowsPerCall;
          if (typeof grows === "string") {
            const spec = value as { rows: unknown[]; perCall: number; start?: number };
            const n = Math.min(
              spec.rows.length,
              (spec.start ?? 0) + (callCounts[grows] ?? 0) * spec.perCall,
            );
            // A `from` argument is honoured the way the recorder honours it —
            // the SUFFIX, not the whole list — so a spec can watch a caller
            // that appends as well as one that re-reads.
            const from = typeof args.from === "number" ? args.from : 0;
            return Promise.resolve(spec.rows.slice(from, n));
          }
          // The BY-ARG sentinel: a reply per value of one argument — a recorder
          // that answers turn 0 and turn 1 differently. A value with no entry
          // resolves null, the way a turn past the recording does.
          // A sentinel's entry may be a by-arg sentinel again: a reply per
          // value of one argument, then of another.
          let byArg = (value as { __mockByArg?: string } | null)?.__mockByArg;
          if (typeof byArg === "string") {
            let reply: unknown = value;
            while (typeof byArg === "string") {
              const table = (reply as { values: Record<string, unknown> }).values;
              // A dotted name reaches into an argument (`pick.targetId`).
              const at = byArg
                .split(".")
                .reduce<unknown>((v, k) => (v as Record<string, unknown> | null)?.[k], args);
              reply = table[String(at)] ?? null;
              byArg = (reply as { __mockByArg?: string } | null)?.__mockByArg;
            }
            // The reply may itself be one of the sentinels below.
            value = reply;
          }
          // The HUD-AFTER sentinel: the HUD up for `polls` reads after each
          // start, then gone — one auto battle per start (`hudAfter`).
          const hudCmd = (value as { __mockHudAfter?: string } | null)?.__mockHudAfter;
          if (typeof hudCmd === "string") {
            let since = 0;
            let i = log.length - 1;
            for (; i >= 0 && log[i]!.command !== hudCmd; i--)
              if (log[i]!.command === command) since++;
            if ((value as { turnLimitPause?: boolean }).turnLimitPause) {
              const up =
                i >= 0 && !log.slice(i).some((c) => c.command === "battle_resume_turn_limit");
              return Promise.resolve({
                open: up,
                waiting: false,
                auto: false,
                turns: 0,
                turn_limit_pause: up,
              });
            }
            const open = i >= 0 && since <= (value as { polls: number }).polls;
            return Promise.resolve({ open, waiting: false, auto: open });
          }
          // The ARTIFACT-ROWS sentinel: a vault row per requested id, at the
          // stated level — the refresh an upgrade run does on what it changed.
          const rowsAt = (value as { __mockArtifactRows?: number } | null)?.__mockArtifactRows;
          if (typeof rowsAt === "number") {
            const ids = (args.ids as number[] | undefined) ?? [];
            const primaryValue = (value as { __mockPrimaryValue: number }).__mockPrimaryValue;
            return Promise.resolve({
              artifacts: ids.map((id) => ({
                id,
                kindId: 1,
                setKindId: 1,
                rankId: 5,
                rarityId: 4,
                level: rowsAt,
                ascendLevel: 0,
                requiredFraction: 0,
                readOnly: false,
                // The primary scales with the level — the whole reason a card
                // cannot be redrawn from the level alone. 10 HP per level, so
                // the number on the card moves visibly when a refresh lands.
                primary: {
                  id: 1,
                  isAbsolute: 1,
                  level: 0,
                  statValue: primaryValue,
                  mValue: 0,
                  glyphValue: 0,
                },
                secondary: [],
              })),
            });
          }
          // The COUNT-OF-ARG sentinel: answer with the length of one of the
          // command's own array arguments — "I acted on all of them".
          const countArg = (value as { __mockCountOfArg?: string } | null)?.__mockCountOfArg;
          if (typeof countArg === "string") {
            const list = args[countArg];
            return Promise.resolve(Array.isArray(list) ? list.length : 0);
          }
          // The BATCH-PLAN sentinel: one empty plan per requested target, hero
          // ids echoed back — the honest "nothing to move" default.
          if ((value as { __mockEquipPlans?: boolean } | null)?.__mockEquipPlans) {
            const targets = (args.targets as { heroId: number }[] | undefined) ?? [];
            return Promise.resolve(
              targets.map((t) => ({
                heroId: t.heroId,
                outcome: { planned: true, route: "bulk", steps: [] },
                error: null,
              })),
            );
          }
          // The ECHO sentinel: a fixed reply shape with one field filled from
          // the call's own argument.
          const echoArg = (value as { __mockEchoArg?: string } | null)?.__mockEchoArg;
          if (typeof echoArg === "string") {
            const spec = value as { __mockEchoInto: string; shape: Record<string, unknown> };
            return Promise.resolve({ ...spec.shape, [spec.__mockEchoInto]: args[echoArg] ?? [] });
          }
          // The SLOW sentinel: answer late, so the caller's in-flight UI is
          // observable — but DO answer, so nothing outlives the test.
          const slowMs = (value as { __mockSlowMs?: number } | null)?.__mockSlowMs;
          if (typeof slowMs === "number") {
            return new Promise((resolve) => {
              setTimeout(() => resolve((value as { value: unknown }).value), slowMs);
            });
          }
          const raw = (value as { __mockBytes?: number[] } | null)?.__mockBytes;
          if (raw) return Promise.resolve(new Uint8Array(raw).buffer);
          return Promise.resolve(typeof value === "function" ? value(args) : value);
        },
      };

      // Lets a spec push a backend event (runner status, optimizer progress, …).
      mockWindow.__emit = (name, payload) => {
        for (const handler of [...(listeners.get(name)?.values() ?? [])])
          handler({ event: name, payload });
      };
      // Whether anything in the page listens for `name` yet — what
      // `emitTauriEvent` waits on before it emits.
      mockWindow.__listening = (name) => (listeners.get(name)?.size ?? 0) > 0;
    },
    { canned: responses as Record<string, unknown>, label: options.window ?? "main" },
  );
}

/** Every invoke the page has made so far, in order. */
export async function readInvokeLog(page: Page): Promise<InvokeCall[]> {
  return page.evaluate(() => (window as unknown as MockWindow).__invokeLog ?? []);
}

/**
 * One `selectArtifacts` push from SellfileCreator, in the shape the backend
 * relays (Rust `sfclink::server::SfcSelection`).
 *
 * The payload is an OBJECT, not the bare id array it once was: we announce
 * SFC's `autoSellSupported`, so every push also states which way its picker
 * was set. `sell` defaults to false — the view half, which only ever shows a
 * piece — so a spec about the SELECTION says nothing about selling, and the
 * specs that do drive sell mode have to ask for it in as many words.
 */
export async function emitSfcSelection(
  page: Page,
  ids: number[],
  opts: { sell?: boolean; account?: string } = {},
): Promise<void> {
  await emitTauriEvent(page, SFC_SELECT_EVENT, {
    player_id: opts.account ?? null,
    ids,
    sell: opts.sell ?? false,
  });
}

/**
 * Pushes a backend event into the page, as the Rust side would — once the
 * page listens for it.
 *
 * A page subscribes in an effect, after its first render, so an event
 * emitted right after a navigation click can land before anyone listens and
 * vanish. Alone the subscription wins that race; under a full worker count
 * it loses now and then (a Results tab that never filled). The
 * real backend has the same gap, but a spec that means to prove an event is
 * ignored proves it on a page that is listening, not by racing its mount.
 */
export async function emitTauriEvent(page: Page, name: string, payload: unknown): Promise<void> {
  await page
    .waitForFunction((eventName) => (window as unknown as MockWindow).__listening(eventName), name)
    .catch((e: unknown) => {
      throw new Error(`nothing in the page listens for "${name}": ${String(e)}`);
    });
  await page.evaluate(
    ([eventName, eventPayload]) =>
      (window as unknown as MockWindow).__emit(eventName as string, eventPayload),
    [name, payload] as const,
  );
}

/**
 * Drags files over the window and lets go — the two events the webview
 * emits, in the order a real drag produces them. What the file IS comes from
 * the `identify` mock, not from these paths.
 */
export async function dropFiles(page: Page, paths: string[]): Promise<void> {
  const position = { x: 400, y: 300 };
  await emitTauriEvent(page, "tauri://drag-enter", { paths, position });
  await emitTauriEvent(page, "tauri://drag-drop", { paths, position });
}
