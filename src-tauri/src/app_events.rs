// AUTO-GENERATED FILE — DO NOT EDIT.
// Source:    shared/app-events.json
// Generator: scripts/gen-app-events.mjs (npm run gen:events)

/// The game-names store changed state (`src-tauri/src/game_names.rs`): a
/// read started, moved on, ended, or another language became the one shown.
/// The payload is the store's status; the UI re-reads the names when no
/// read is running.
pub const GAME_NAMES_EVENT: &str = "game://names";

/// The settings were saved (`save_config`). Every window reads them again:
/// each holds its own copy.
pub const CONFIG_SAVED_EVENT: &str = "config://saved";

/// How far the newer version's installer is fetched (`src-tauri/src/updates.rs`),
/// in percent.
pub const UPDATE_PROGRESS_EVENT: &str = "update://progress";

/// How far a long read of the account is (`store::SyncProgress`): the whole
/// vault, then the stats of the champions not read yet. Null when it ended.
/// A sync that reads little says nothing.
pub const SYNC_PROGRESS_EVENT: &str = "store://sync-progress";

/// SellfileCreator has handed over a sellfile (its export button): the
/// verdicts for the account it judges are new. The Gear screen and the
/// optimizer's candidates re-read them on THIS, not on the account sync
/// epoch — a sync re-decodes the whole account, and a sellfile changes
/// no gear (a new sellfile must never rebuild the
/// Gear screen).
pub const SFC_SELLFILE_EVENT: &str = "sfc://sellfile";

/// Another window reset the Sellfile Creator, and this window's frame was
/// cleared and sealed with it: it has to be built again.
pub const SFC_RESET_EVENT: &str = "sfc://reset";

/// What the start of an account's game is doing
/// (`src-tauri/src/account_start.rs`), to the window that asked: Plarium
/// Play switches, the user has to choose there, the game comes up, it logs
/// in. Null when it is over.
pub const ACCOUNT_START_EVENT: &str = "account://start";

/// Gear ids SellfileCreator just selected in its own inspector. SFC pushes
/// its whole selection on every click; the gear page highlights the same
/// pieces, REPLACING rather than adding to what was selected here.
///
/// Heard at APP level, never on the screen: the creator is clicked
/// whatever page this app is showing, and a push that landed while the
/// Gear screen was unmounted used to be lost. The app holds the last
/// one and the screen adopts it when it mounts.
///
/// The payload carries the picker's MODE beside the ids (`sell`), because
/// we announce SFC's `autoSellSupported`: its picker is then a sell/view
/// state rather than a multi/single one, and Mirror acts on it — sell
/// stages those pieces in the game, view opens the one piece and cancels
/// any sell. The flag is a mode, never a length limit, so the ids are
/// always read in full.
///
/// One-way by necessity: SFC has no inbound handler for a selection, so our
/// own gear selection cannot drive the creator's.
pub const SFC_SELECT_EVENT: &str = "sfc://select-artifacts";

/// Event channel the optimizer run pushes progress on (throttled).
pub const OPTIMIZER_PROGRESS_EVENT: &str = "optimizer://progress";

/// Fired with the full run result when a run finishes — a UI that reloaded
/// mid-run (the invoke reply has no receiver anymore) picks the result up
/// here or via `optimizer_status`.
pub const OPTIMIZER_DONE_EVENT: &str = "optimizer://done";

/// Interim top builds while a run is active, every ~5 s — the Results tab
/// shows the best-so-far without waiting for the search to finish.
pub const OPTIMIZER_TOP_EVENT: &str = "optimizer://top";

/// Fired mid-sync once the vault + roster are stored, before the (slower)
/// per-champion stat capture — the gear/champion screens reload on THIS so
/// a gear or level change shows as soon as it has been read.
pub const SYNC_BULK_READY_EVENT: &str = "store://sync-bulk-ready";

/// An agent wants something done: the MCP server (or the chat window,
/// through the same door) hands ONE JSON-RPC request to the MAIN window,
/// which owns the tool registry (`src/agentTools.ts`) and answers with
/// the `agent_reply` command. Payload: `{ id, method, params, elicit }` —
/// `id` is Rust's ticket for the pending call, `method` is `tools/list`
/// or `tools/call`, and `elicit` says whether the calling client can be
/// asked a question mid-call (MCP elicitation) — without it, a game
/// action asks in the app's own dialog instead.
pub const AGENT_CALL_EVENT: &str = "agent://call";

/// An OpenAI-shaped chat request for the CHAT window's local model, from
/// the `/v1/chat/completions` door the agent server opens. Payload:
/// `{ id, request }`; the window answers with `agent_reply` (one JSON
/// response) or, for a streaming request, `agent_reply_chunk` per delta
/// and `agent_reply` to close.
pub const AGENT_CHAT_EVENT: &str = "agent://chat";

/// The recorder's set of fights changed: one just STARTED (its first turn
/// landed, so it can seed a team) or one was archived. Surfaces built from
/// past fights listen on this — without it a list fetched once at mount
/// stays at its mount-time answer for the life of the page, which is why
/// a battle fought with the Teams page open never appeared in it.
///
/// Carries nothing: every listener re-reads the list it actually wants
/// (memory, archive, or both), and a payload would only be a second copy
/// of an answer they each have to fetch anyway.
pub const FIGHT_CHANGED_EVENT: &str = "recorder://fight-changed";

/// A Best move search's tree was written (Settings › Best move › Record
/// Best move trees). Sent to the search-tree window only; the payload is
/// the key of the fight it was kept with, which that window reads again.
pub const SEARCH_TREE_SAVED_EVENT: &str = "search-tree://saved";

/// The open search-tree window is asked to show one fight's trees (the
/// Battle page's button, `search_tree_open`); the payload is the fight's
/// key. A window opened by that ask reads the key from its address.
pub const SEARCH_TREE_SHOW_EVENT: &str = "search-tree://show";

/// A window hands the pace graph's numbers to the graph's own
/// window: the series, its champions, the place's shape and turn cap. Sent
/// on every change while the Battle page shows a fight, and in answer to
/// PACE_READY_EVENT.
#[allow(dead_code)]
pub const PACE_DATA_EVENT: &str = "pace://data";

/// The pace graph's window asks for the numbers there are now (a
/// PACE_DATA_EVENT in answer): it has loaded, or was asked for again. The
/// payload is the label of the window whose battle it shows.
pub const PACE_READY_EVENT: &str = "pace://ready";

/// The Summons page's document changed for one account: the app saw a
/// summon (a shard count fell and new champions came), read the game's
/// summon rules or events, or a count was set by hand. The payload is the
/// account id; the page re-reads that account's document when it is the
/// one shown.
pub const SUMMONS_CHANGED_EVENT: &str = "summons://changed";
