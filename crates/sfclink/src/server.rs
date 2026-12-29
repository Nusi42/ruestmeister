//! WebSocket server that speaks the SellfileCreator protocol, so SFC drives
//! off Rüstmeister's live game gear in place of RSL Helper.
//!
//! Rüstmeister is the server; SFC connects as the client. On `requestSfcSync`
//! the server reads gear from the game bridge and pushes it; on
//! `uploadSfcFile` it decides that gear from the recipe document it sent.

use crate::apply::{self, ArtifactsResponse, SellPreview};
use crate::decide::DecisionLib;
use crate::protocol::{
    ErrorResponse, Incoming, Notification, Response, CAP_AUTO_SELL, CAP_SFC_DOCUMENT,
    INTERNAL_ERROR, INVALID_PARAMS, METHOD_NOT_FOUND,
};
use crate::verdicts::VerdictStore;
use futures_util::future::BoxFuture;
use futures_util::{SinkExt, StreamExt};
use gamelink::GameLink;
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::handshake::server as shake;
use tokio_tungstenite::tungstenite::http::StatusCode;
use tokio_tungstenite::tungstenite::Message;

/// Result of an applied sellfile, surfaced to the app.
pub type UploadResult = SellPreview;

/// Callback the host installs to receive an applied-sellfile preview
/// (e.g. to show it / gate a sell). Shared across connections.
pub type OnUpload = Arc<dyn Fn(UploadResult) + Send + Sync>;

/// SFC's current gear selection, as one `selectArtifacts` push carries it.
///
/// The two fields are one statement, which is why they travel together: the
/// ids the creator has picked, and — since we announce [`CAP_AUTO_SELL`] —
/// what the picker was set to when they were picked.
#[derive(Debug, Clone, serde::Serialize)]
pub struct SfcSelection {
    /// The account the ids belong to, as the creator stamped it: two creators
    /// may be open on two accounts. None while its account has no id yet.
    pub player_id: Option<String>,
    pub ids: Vec<i64>,
    /// SFC's picker: `true` = sell (its multi-select), `false` = view.
    ///
    /// Under [`CAP_AUTO_SELL`] this is an INSTRUCTION, not a hint about how
    /// the user clicked — sell means "these are the pieces I want sold". It
    /// still reports the MODE and never a length limit: `true` can carry one
    /// id and `false` carries at most one, so `ids` is always read in full.
    pub sell: bool,
}

/// Callback the host installs to receive SFC's current gear selection, so
/// clicking a piece in the creator can highlight the same piece here.
/// Shared across connections.
pub type OnSelect = Arc<dyn Fn(SfcSelection) + Send + Sync>;

/// The game to read for an account a creator asks for: that account's own
/// while it is open, else the host's default. The read still checks who is
/// logged in there.
pub type GameOf = Arc<dyn Fn(Option<&str>) -> GameLink + Send + Sync>;

/// One account's last synced gear, as the account store holds it — the SAME
/// raw wire shape the bridge returns — plus who it belongs to.
pub struct StoredSnapshot {
    /// The game's player id ("um12345678"); `None` for the store's local
    /// placeholder account, which has no identity to tell the creator.
    pub player_id: Option<String>,
    /// The in-game player name, when the sync captured one.
    pub player_name: Option<String>,
    pub artifacts: Value,
    pub champions: Value,
}

/// The account store's copy of the last synced gear, for ONE account.
///
/// `Some(id)` asks for that account and must answer `None` when the store
/// has never synced it; `None` asks for whichever account synced most
/// recently.
///
/// The creator must keep working with the game closed. The app's own Gear
/// screen reads this store, so without the fallback the two disagree
/// flatly: gear on screen here, "no gear items" in the creator.
/// Installed by the host so this crate needs no store
/// dependency.
pub type StoredGear = Arc<dyn Fn(Option<&str>) -> Option<StoredSnapshot> + Send + Sync>;

/// Adds what the creator needs on a champion row that the bridge's own row
/// lacks — her NAME above all (the bridge emits type ids; names live in the
/// app's hero corpus and the game's localization), plus the rarity, affinity
/// and reserve-vault flag under the keys SFC's importer reads. Installed by
/// the host, which owns the corpus; async because the localized names come
/// from the game on first use.
pub type EnrichChampions = Arc<dyn Fn(Vec<Value>) -> BoxFuture<'static, Vec<Value>> + Send + Sync>;

/// SFC's `lastUsed` rows (`[{ id, lastUse }]`, `lastUse` a Julian day) for
/// one account — `None` asks for the most recent one, like [`StoredGear`].
/// Installed by the host, which keeps the usage record; unset, the feed
/// sends the empty list it always sent.
pub type LastUsed = Arc<dyn Fn(Option<&str>) -> Value + Send + Sync>;

/// One connected creator, as far as an unsolicited push needs to know it:
/// where to write, and which account it last asked about.
///
/// The account is the load-bearing half. A push is not a broadcast of one
/// snapshot — each creator gets ITS account's gear, read the same way
/// `requestSfcSync` reads it, because two windows may sit on two accounts
/// and a stamp naming the wrong one is either dropped by SFC or, worse,
/// merged into the wrong account.
struct Subscriber {
    tx: mpsc::UnboundedSender<Message>,
    /// What this connection last asked for, kept verbatim so an unsolicited
    /// push stamps exactly as its `requestSfcSync` answer would have.
    asked: Stamp,
}

/// Where a gear read is allowed to come from.
///
/// An unsolicited push is triggered BY the account sync, at the moment it has
/// written the vault and roster — so the store already holds exactly what the
/// game would answer, and asking the game again would pay a second full vault
/// walk (~3.8 s on its main thread) for a byte-identical answer. A `.sfc`
/// upload reads the store too: the creator waits on its answer.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Source {
    /// The running game first, the store when it cannot answer — what a
    /// creator's own `requestSfcSync` gets.
    Live,
    /// The store only. For a caller that has just written it.
    Stored,
}

/// Every creator currently connected AND synced, shared across connections.
///
/// A plain `std::sync::Mutex` rather than tokio's: it is only ever held to
/// clone or prune the small vector, never across an await, and the pushes
/// themselves happen outside the lock.
type Clients = Arc<Mutex<Vec<Subscriber>>>;

pub struct SfcServer {
    game_of: GameOf,
    on_upload: Option<OnUpload>,
    on_select: Option<OnSelect>,
    /// Falls back to the account store when the game is not running.
    stored_gear: Option<StoredGear>,
    /// Names (and more) for the champion rows the sync pushes.
    enrich_champions: Option<EnrichChampions>,
    /// When each piece was last used, for SFC's Last use filter.
    last_used: Option<LastUsed>,
    /// What the creator should CALL us wherever its UI names the application
    /// it talks to. Installed by the host, which owns the product name;
    /// unset, no `capabilities` packet is sent at all.
    client_name: Option<String>,
    outside: Option<Arc<dyn Fn() -> bool + Send + Sync>>,
    /// The last sellfile SFC uploaded and its verdicts, read by the gear
    /// page's SFC filters.
    verdicts: VerdictStore,
    /// Who to push a gear change to, unasked (see [`SfcServer::push_update`]).
    clients: Clients,
    /// One push at a time, and a burst folded into one more: see
    /// [`SfcServer::push_update`].
    pushing: tokio::sync::Mutex<()>,
    push_again: std::sync::atomic::AtomicBool,
    /// SFC's decision library, when it is installed.
    ///
    /// Its presence is what decides which document we ASK for: with it we
    /// announce [`CAP_SFC_DOCUMENT`] and SFC sends the `.sfc` recipe
    /// document, which is the only form a safeguard rescue survives in.
    /// Absent, no sellfile can be judged at all: this app takes only the
    /// `.sfc` document, and judging one is what the library is for.
    decide: Option<&'static DecisionLib>,
}

/// Whether a connection comes from this app or this PC's own server. The
/// port is open to every web page a browser shows, and a browser always says
/// which page asks; a caller that names none is no browser.
fn from_here(origin: Option<&str>) -> bool {
    let Some(origin) = origin else { return true };
    let host = origin.split_once("://").map_or("", |(_, rest)| rest);
    let host = host.rsplit_once(':').map_or(host, |(h, _)| h);
    matches!(host, "localhost" | "127.0.0.1" | "asset.localhost" | "tauri.localhost")
}

impl SfcServer {
    pub fn new(game_of: GameOf, on_upload: Option<OnUpload>) -> Self {
        Self {
            game_of,
            on_upload,
            on_select: None,
            stored_gear: None,
            enrich_champions: None,
            last_used: None,
            client_name: None,
            outside: None,
            verdicts: VerdictStore::new(),
            clients: Clients::default(),
            pushing: tokio::sync::Mutex::new(()),
            push_again: std::sync::atomic::AtomicBool::new(false),
            decide: None,
        }
    }

    /// Installs the selection callback — SFC's gear selection, pushed here.
    pub fn on_select(mut self, cb: OnSelect) -> Self {
        self.on_select = Some(cb);
        self
    }

    /// Installs the account-store fallback, used when the game is closed.
    pub fn stored_gear(mut self, src: StoredGear) -> Self {
        self.stored_gear = Some(src);
        self
    }

    /// Installs the `lastUsed` source.
    pub fn last_used(mut self, f: LastUsed) -> Self {
        self.last_used = Some(f);
        self
    }

    /// Installs the champion-row enrichment (names, rarity, affinity).
    pub fn enrich_champions(mut self, f: EnrichChampions) -> Self {
        self.enrich_champions = Some(f);
        self
    }

    /// Whether a creator opened as a file in a browser may connect, asked on
    /// every connection. Such a page has the origin `null`, and so has any web
    /// page that hides its own, so it is the user's to allow.
    pub fn outside(mut self, f: impl Fn() -> bool + Send + Sync + 'static) -> Self {
        self.outside = Some(Arc::new(f));
        self
    }

    /// Names US to the creator — what its UI calls the application it talks
    /// to ("Connect to …", "Push … Sellfile"). Unnamed it says "RSL Helper",
    /// a different product the user may also be running.
    ///
    /// The EMBEDDED creator is named by its launch URL (`?clientName`), which
    /// this cannot reach: a creator the user installed separately has no
    /// launch URL of ours, and the socket is the only channel left. SFC
    /// persists the last name it was told, so this also spares a standalone
    /// creator the "RSL Helper" flash on its next start.
    pub fn client_name(mut self, name: impl Into<String>) -> Self {
        self.client_name = Some(name.into());
        self
    }

    /// Serves verdicts into the host's store, so the app can read what the
    /// last uploaded sellfile says about each piece.
    pub fn verdicts(mut self, store: VerdictStore) -> Self {
        self.verdicts = store;
        self
    }

    /// Installs SFC's decision library, switching the upload to the `.sfc`
    /// recipe document — the only sellfile shape this app takes.
    pub fn decide(mut self, lib: &'static DecisionLib) -> Self {
        self.decide = Some(lib);
        self
    }

    /// Opens the port. Binding is separate from serving so the host learns
    /// AT ONCE whether the port was free — a detached task that fails its
    /// bind seconds later is what made the badge guess.
    pub async fn bind(self, port: u16) -> std::io::Result<BoundServer> {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let listener = TcpListener::bind(addr).await?;
        log::info!("SFC server listening on ws://localhost:{port}/");
        Ok(BoundServer { listener, server: Arc::new(self) })
    }

    /// Binds and serves in one go (tests and simple hosts).
    pub async fn serve(self, port: u16) -> std::io::Result<()> {
        self.bind(port).await?.serve().await
    }

    async fn handle_connection(&self, stream: TcpStream) -> Result<(), String> {
        let outside = self.outside.as_ref().is_some_and(|f| f());
        // The error type is tungstenite's own.
        #[allow(clippy::result_large_err)]
        let check = |req: &shake::Request, res: shake::Response| {
            let origin = req.headers().get("origin").and_then(|o| o.to_str().ok());
            if from_here(origin) || (outside && origin == Some("null")) {
                return Ok(res);
            }
            log::warn!("SFC: a page of {} was refused", origin.unwrap_or("?"));
            let mut no = shake::ErrorResponse::new(None);
            *no.status_mut() = StatusCode::FORBIDDEN;
            Err(no)
        };
        let ws =
            tokio_tungstenite::accept_hdr_async(stream, check).await.map_err(|e| e.to_string())?;
        log::info!("SFC connected");
        let (mut writer, mut reader) = ws.split();

        // Outbound is funneled through a channel so request handlers and the
        // sync push can both write without sharing the sink.
        let (tx, mut rx) = mpsc::unbounded_channel::<Message>();
        let pump = async {
            while let Some(msg) = rx.recv().await {
                if writer.send(msg).await.is_err() {
                    break;
                }
            }
        };

        let handle = async {
            while let Some(frame) = reader.next().await {
                let msg = frame.map_err(|e| e.to_string())?;
                if let Message::Text(text) = msg {
                    self.dispatch(&text, &tx).await;
                }
            }
            Ok::<(), String>(())
        };

        let out = tokio::select! {
            _ = pump => Ok(()),
            r = handle => r,
        };
        // This connection is over: forget it, so a later push does not read
        // gear for a creator that is gone. `subscribe` prunes closed senders
        // too, but only when something is actually pushed — a creator that
        // connects and disconnects all day would otherwise accumulate here.
        self.forget(&tx);
        log::info!("SFC disconnected");
        out
    }

    /// Records this connection as a push target for `asked`'s account, or
    /// updates the account if it already is one.
    ///
    /// Called from `requestSfcSync` rather than on accept: before that
    /// request there is nothing to push TO — SFC has not said which account
    /// it is on, and pushing an unstamped snapshot would have the creator
    /// file the running game's vault under whatever account it happens to
    /// show. A creator re-syncing (an account switch on its side) simply
    /// re-registers with the new stamp.
    fn subscribe(&self, tx: &mpsc::UnboundedSender<Message>, asked: Stamp) {
        let Ok(mut clients) = self.clients.lock() else { return };
        // Closed senders are swept here as well: this is the one moment a
        // push target list is already in hand and being written.
        clients.retain(|c| !c.tx.is_closed());
        match clients.iter_mut().find(|c| c.tx.same_channel(tx)) {
            Some(existing) => existing.asked = asked,
            None => clients.push(Subscriber { tx: tx.clone(), asked }),
        }
    }

    /// Drops this connection from the push targets.
    fn forget(&self, tx: &mpsc::UnboundedSender<Message>) {
        if let Ok(mut clients) = self.clients.lock() {
            clients.retain(|c| !c.tx.same_channel(tx) && !c.tx.is_closed());
        }
    }

    async fn dispatch(&self, text: &str, tx: &mpsc::UnboundedSender<Message>) {
        let incoming: Incoming = match serde_json::from_str(text) {
            Ok(m) => m,
            Err(e) => {
                log::warn!("SFC: unparseable frame: {e}");
                return;
            }
        };
        log::debug!("SFC → {}", incoming.method);

        match incoming.method.as_str() {
            "requestSfcSync" => {
                // The account SFC is syncing for, when its active account is
                // bound to one. It picks WHICH account's gear is served; the
                // notifications are then stamped with the identity of the
                // account actually served (see `Identity::stamp_or`).
                let asked = Stamp::from_params(&incoming.params);
                // Who we ARE, ahead of whatever this request answers with,
                // so what it announces is in force by the time inbound data
                // can act on it. Announced on EVERY `requestSfcSync`:
                // re-sending within one connection is free (the payload is
                // constant) and SFC drops the announced set when the socket
                // closes — the NAME it keeps.
                //
                // Deliberately outside the `match` below: a read FAILURE is
                // exactly when the user is reading SFC's error text and most
                // needs to see WHICH application produced it. Naming
                // ourselves only on the happy path left a standalone creator
                // calling us "RSL Helper" for that whole session.
                //
                // Sent whether or not we have a NAME. The two are separate
                // facts — the token list says which protocol we speak, the
                // name is a label — and gating the list on the label meant an
                // unnamed server announced nothing, so SFC fell back to
                // uploading a compiled `.hsf` this app has no handler for.
                send_capabilities(tx, self.client_name.as_deref());
                // Read BEFORE acking. An unreachable game bridge used to be
                // swallowed into an empty artifact list, which SFC imports as
                // "the database held no gear" — a read FAILURE presented to
                // the user as an empty account. Answer with the error instead;
                // SFC surfaces its `message`, and a retry costs one click.
                match self.snapshot(&asked, Source::Live).await {
                    Ok(gear) => {
                        // Registered only once the read SUCCEEDED, and with
                        // the stamp this answer carries: a connection whose
                        // very first sync failed has nothing to be kept
                        // current about, and the next `requestSfcSync` (SFC
                        // retries on a click) registers it then.
                        self.subscribe(tx, asked.clone());
                        self.reply_ok(&incoming.id, json!({ "ok": true }), tx);
                        push_gear(tx, &gear, &gear.identity.stamp_or(&asked));
                    }
                    Err(e) => {
                        log::warn!("SFC sync: {e}");
                        if let Some(id) = &incoming.id {
                            send(tx, &ErrorResponse::new(id.clone(), INTERNAL_ERROR, e));
                        }
                    }
                }
            }
            // The `.sfc` RECIPE DOCUMENT — the only sellfile shape we take.
            // SFC sends it because we announce CAP_SFC_DOCUMENT, which
            // REPLACES `uploadSellfile`; that is why no handler for the
            // compiled `.hsf` exists here.
            "uploadSfcFile" => self.on_upload_sfc_document(&incoming, tx).await,
            // A compiled `.hsf`, which only arrives when we did NOT announce
            // CAP_SFC_DOCUMENT — i.e. the decision library is missing. SFC
            // shows this message, so it names the actual cause rather than
            // letting the catch-all say "unknown method" about a method the
            // creator was right to send.
            "uploadSellfile" => {
                log::warn!("SFC sent a compiled sellfile: the decision library is missing");
                let id = incoming.id.clone().unwrap_or(Value::Null);
                send(
                    tx,
                    &ErrorResponse::new(
                        id,
                        INVALID_PARAMS,
                        "this app reads the .sfc recipe document, not a compiled sellfile —                          its decision library is missing, so reinstall it",
                    ),
                );
            }
            "selectArtifacts" => {
                // SFC applies its own selection optimistically and ignores
                // what we answer, so this acknowledges first and then hands
                // the ids to the app — a slow consumer must not stall the ack.
                self.reply_ok(&incoming.id, json!({ "ok": true }), tx);
                if let Some(cb) = &self.on_select {
                    // Non-numeric entries are dropped rather than failing the
                    // whole selection: a partial highlight beats none.
                    let ids: Vec<i64> = incoming
                        .params
                        .get("artifactIds")
                        .and_then(Value::as_array)
                        .map(|a| a.iter().filter_map(Value::as_i64).collect())
                        .unwrap_or_default();
                    // The picker, which we asked to be a sell/view state by
                    // announcing `CAP_AUTO_SELL`. Absent — an SFC too old to
                    // send it — reads as VIEW: the passive half, which only
                    // ever shows a piece, so a silent default cannot put the
                    // game into sell mode on its own.
                    let sell = param(&incoming.params, "multiSelect")
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    log::debug!("SFC selected {} artifact(s), sell={sell}", ids.len());
                    let player_id = Stamp::from_params(&incoming.params).player_id;
                    cb(SfcSelection { player_id, ids, sell });
                }
            }
            other => {
                if let Some(id) = &incoming.id {
                    send(
                        tx,
                        &ErrorResponse::new(
                            id.clone(),
                            METHOD_NOT_FOUND,
                            format!("unknown method: {other}"),
                        ),
                    );
                }
            }
        }
    }

    /// A gear snapshot ready to push: read for `asked`'s account, with the
    /// champion rows enriched.
    ///
    /// One function because a `requestSfcSync` answer and an unsolicited
    /// push must be byte-identical — the creator cannot tell them apart and
    /// must not be able to. Enrichment in particular is not optional: an
    /// un-enriched push would replace every champion's name with a bare id
    /// on the creator's screen the moment gear moved.
    async fn snapshot(&self, asked: &Stamp, source: Source) -> Result<Gear, String> {
        let mut gear = self.read_gear(asked.player_id.as_deref(), source).await?;
        if let Some(enrich) = &self.enrich_champions {
            let rows = gear.champions.as_array().cloned().unwrap_or_default();
            gear.champions = Value::Array(enrich(rows).await);
        }
        Ok(gear)
    }

    /// Reads gear — from the running game when it is there, otherwise from the
    /// account store's last sync.
    ///
    /// The fallback is what keeps the creator usable with the game closed. The
    /// app's own Gear screen reads that same store, so serving only the live
    /// bridge made the two disagree outright: 8,400 pieces on our screen and
    /// "Database did not contain any gear items" in the creator.
    /// Both sources carry the identical raw ArtifactLog rows —
    /// the store caches exactly what the bridge returned — so neither side
    /// needs a second shape.
    ///
    /// Fallible on purpose: with no game AND no stored sync there is genuinely
    /// nothing to send, and saying so beats pushing an empty list that SFC
    /// imports as an empty account.
    ///
    /// A live read that comes back EMPTY falls through to the store too, not
    /// just a read that errors. The game answers successfully with zero
    /// artifacts whenever no account is loaded yet — the login screen, an
    /// account switch in flight — and treating that as the final word failed
    /// the sync while a perfectly good stored snapshot sat there, which is the
    /// very disagreement this fallback exists to end.
    ///
    /// `wanted` is the account SFC asked for. The running game is only served
    /// when it IS that account — the creator routes inbound gear by the stamp
    /// it carries, so answering a request for account A with account B's
    /// vault would either be dropped by SFC or, worse, merged into the wrong
    /// account. Another account's gear comes from the store, where the sync
    /// keeps every account it has seen.
    ///
    /// `source` decides whether the running game may be asked at all — see
    /// [`Source`]. Everything above describes the `Live` read; a `Stored` one
    /// goes straight to the store, which its caller has just written.
    async fn read_gear(&self, wanted: Option<&str>, source: Source) -> Result<Gear, String> {
        let mut gear = self.read_gear_only(wanted, source).await?;
        // The account the snapshot IS, not the one asked for: a live read
        // names its own player.
        if let Some(f) = &self.last_used {
            gear.last_used = f(gear.identity.player_id.as_deref().or(wanted));
        }
        Ok(gear)
    }

    /// [`Self::read_gear`] without the `lastUsed` rows.
    async fn read_gear_only(&self, wanted: Option<&str>, source: Source) -> Result<Gear, String> {
        // A caller that has JUST written the store (the account sync) asks
        // for `Stored`: re-reading the game here would pay a second ~3.8 s
        // vault walk on its main thread for data already sitting in the
        // store, byte-identical, one function call ago.
        if source == Source::Stored {
            return self.stored_gear_for(wanted);
        }
        // Identity first — one cheap probe — so a game on the wrong account
        // costs nothing, not a multi-second vault walk thrown away. An
        // account the probe cannot name is NOT served for a named request:
        // the stamp would fall back to what SFC asked for and file the
        // running game's vault under that account.
        let link = (self.game_of)(wanted);
        let identity = live_identity(&link).await;
        let serve_live = match (wanted, &identity.player_id) {
            (Some(w), Some(live_id)) if w != live_id => {
                log::info!(
                    "SFC sync: the game is on account {live_id}, the creator asked \
                     for {w}; using the stored sync of {w}"
                );
                false
            }
            (Some(w), None) => {
                log::info!(
                    "SFC sync: the game's account is unknown, the creator asked \
                     for {w}; using the stored sync of {w}"
                );
                false
            }
            _ => true,
        };
        let live = if !serve_live {
            None
        } else {
            // Two independent reads; the roster without the gear (or the
            // reverse) would strand every piece as unequipped, so a
            // half-read falls back rather than shipping half a truth.
            match tokio::try_join!(link.artifacts_raw(), link.champions_raw()) {
                Ok((raw, champs)) => Some((raw, champs, identity)),
                Err(e) => {
                    log::info!("SFC sync: game unreadable ({e}); using the stored sync");
                    None
                }
            }
        };

        // The live read first, then the store — and the store is consulted
        // when the live read yielded NOTHING as well as when it failed.
        if let Some((raw_artifacts, raw_champions, identity)) = live {
            match split_gear(&raw_artifacts, &raw_champions, identity) {
                Some(gear) => return Ok(log_gear("the game", gear)),
                None => log::info!(
                    "SFC sync: the game reported no gear (no account loaded?); \
                     using the stored sync"
                ),
            }
        }

        self.stored_gear_for(wanted)
    }

    /// The account store's last sync, carved into the notification shape.
    /// The live read's fallback, and the whole answer for a `Stored` read.
    fn stored_gear_for(&self, wanted: Option<&str>) -> Result<Gear, String> {
        let stored = self.stored_gear.as_ref().and_then(|f| f(wanted)).ok_or_else(|| {
            match wanted {
                // The creator named an account this app has never seen: say
                // which, since "no gear" would read as an empty vault.
                Some(w) => format!(
                    "account {w} has not been synced by Rüstmeister — open the game on \
                     that account and sync once, then retry"
                ),
                None => "the game is not running and no account has been synced yet — \
                         start the game or sync once, then retry"
                    .to_string(),
            }
        })?;
        let identity = Identity { player_id: stored.player_id, player_name: stored.player_name };
        split_gear(&stored.artifacts, &stored.champions, identity)
            .map(|gear| log_gear("the last sync", gear))
            .ok_or_else(|| "the last sync reported no gear".to_string())
    }

    /// Takes SFC's `.sfc` RECIPE DOCUMENT and decides the account's gear from
    /// it, using SFC's own decision library.
    ///
    /// This is the route that can answer "a safeguard rescued this piece". A
    /// `.hsf` is the generator's FLATTENED output and `cleanHsfForExport`
    /// strips the marker that says so, which is why the document is worth
    /// asking for at all.
    async fn on_upload_sfc_document(
        &self,
        incoming: &Incoming,
        tx: &mpsc::UnboundedSender<Message>,
    ) {
        let id = incoming.id.clone().unwrap_or(Value::Null);
        // Sent only in answer to our own capability, so a missing library
        // here means the announcement and the state disagree — refuse rather
        // than silently dropping the user's export.
        let Some(lib) = self.decide else {
            send(
                tx,
                &ErrorResponse::new(id, METHOD_NOT_FOUND, "the decision library is not installed"),
            );
            return;
        };
        // The document arrives inline under `params.data`, as an OBJECT
        // rather than as file text.
        let Some(data) = incoming.params.get("data") else {
            send(tx, &ErrorResponse::new(id, INVALID_PARAMS, "missing sellfile data"));
            return;
        };
        let name = incoming
            .params
            .get("fileName")
            .and_then(|v| v.as_str())
            .unwrap_or("uploaded.sfc")
            .to_string();

        let asked = Stamp::from_params(&incoming.params);
        match self.decide_document(lib, data, asked.player_id.as_deref()).await {
            Ok(preview) => {
                log::info!(
                    "SFC uploadSfcFile {name}: {} sell / {} keep of {} ({} kept by safeguards)",
                    preview.sell,
                    preview.keep,
                    preview.total,
                    preview.items.iter().filter(|i| i.safeguarded).count(),
                );
                self.verdicts.set(
                    name.clone(),
                    data.to_string(),
                    asked.player_id.clone(),
                    &preview,
                    // Gear tag 0: this crate reads gear through an injected
                    // provider and has no access to the app's snapshot store,
                    // so it cannot name the vault it just judged. The answer is
                    // therefore never reused — the app's first read re-judges
                    // and records the tag it knows. Claiming a tag here would
                    // be the one dangerous move: a wrong match serves verdicts
                    // about gear the user no longer has.
                    0,
                );
                if let Some(cb) = &self.on_upload {
                    cb(preview);
                }
                send(tx, &Response::ok(id, json!({ "ok": true, "savedAs": name })));
            }
            Err(e) => {
                // SFC only says "see console", and a release build has none:
                // the log file is where a user's report finds the reason.
                log::warn!("SFC uploadSfcFile {name} refused: {e}");
                send(tx, &ErrorResponse::new(id, INTERNAL_ERROR, e))
            }
        }
    }

    /// Decides current gear from a `.sfc` document.
    async fn decide_document(
        &self,
        lib: &'static DecisionLib,
        document: &Value,
        wanted: Option<&str>,
    ) -> Result<SellPreview, String> {
        // The store, never the game: the account sync keeps it seconds old
        // while the game runs, and a live read is a full vault walk (~9 s on
        // a large vault) the creator waits on — it gives up after 60 s, and
        // gave up after 15 s before. Nothing is lost by a few seconds: the
        // app re-judges against its own snapshot on its first read anyway.
        let gear = self.read_gear(wanted, Source::Stored).await?;
        decide_gear(lib, document, &gear.artifacts, &gear.champions)
    }

    /// Pushes current gear to every connected creator, unasked — the app's
    /// own sync calling out that gear or the roster moved.
    ///
    /// Without this the creator only ever learns what it asked for at
    /// connect time: levelling a piece, selling one or moving gear between
    /// champions left it building a sellfile against a vault that no longer
    /// existed, and the only cure was a manual reconnect.
    /// SFC merges an unsolicited `artifacts`/`champions`
    /// notification exactly as it merges the ones answering its own
    /// `requestSfcSync`, so nothing new is spoken on the wire here — the
    /// same five notifications, sent at a different moment.
    ///
    /// Reads are grouped by ACCOUNT, not per connection: two creator windows
    /// on one account cost one vault read between them, and the read is the
    /// expensive part (a full walk over ~8,000 pieces). Accounts are still
    /// read separately, because each creator must be stamped with its own.
    ///
    /// Cheap when nobody is listening: with no subscriber this touches
    /// neither the game nor the store and returns at once, which is what
    /// lets the sync call it unconditionally.
    ///
    /// `source` is how the caller says whether the store is already current
    /// — see [`Source`]. The sync passes `Stored` and so pays nothing beyond
    /// the store read it has just made possible.
    ///
    /// ONE push runs at a time, and the calls that arrive meanwhile fold into
    /// one more after it. Writers call this per write — an equip batch once
    /// per champion, a sync once for the roster and again for the vault —
    /// and two pushes in flight could reach the creator out of order, the
    /// older gear landing last and standing.
    pub async fn push_update(&self, source: Source) {
        use std::sync::atomic::Ordering::SeqCst;
        self.push_again.store(true, SeqCst);
        loop {
            // A push already running sees the flag and goes round again.
            let Ok(running) = self.pushing.try_lock() else { return };
            while self.push_again.swap(false, SeqCst) {
                self.push_once(source).await;
            }
            drop(running);
            // A call that raised the flag between the last swap and the
            // unlock found the lock still held and left it to us.
            if !self.push_again.load(SeqCst) {
                return;
            }
        }
    }

    async fn push_once(&self, source: Source) {
        let targets = {
            let Ok(mut clients) = self.clients.lock() else { return };
            clients.retain(|c| !c.tx.is_closed());
            clients.iter().map(|c| (c.tx.clone(), c.asked.clone())).collect::<Vec<_>>()
        };
        if targets.is_empty() {
            return;
        }
        // One read per DISTINCT account asked for. `None` (a creator whose
        // own account is unbound) is its own group: it means "whatever this
        // app is showing", which is not the same question as any named id.
        let mut wanted: Vec<Option<String>> = Vec::new();
        for (_, asked) in &targets {
            if !wanted.contains(&asked.player_id) {
                wanted.push(asked.player_id.clone());
            }
        }
        for account in wanted {
            // The stamp of the first target in this group is a stand-in only
            // for the read; each target is then stamped with its OWN, so a
            // player NAME that one creator sent and another did not cannot
            // leak between them.
            let Some((_, probe)) = targets.iter().find(|(_, a)| a.player_id == account) else {
                continue;
            };
            let gear = match self.snapshot(probe, source).await {
                Ok(gear) => gear,
                // A push nobody asked for must fail QUIETLY: the game closing
                // mid-session is the ordinary case, and answering it with an
                // error the creator would surface as a toast would punish the
                // user for a sync they never requested. The creator simply
                // keeps the gear it has until the next successful push.
                Err(e) => {
                    log::debug!("SFC push skipped for {account:?}: {e}");
                    continue;
                }
            };
            for (tx, asked) in targets.iter().filter(|(_, a)| a.player_id == account) {
                push_gear(tx, &gear, &gear.identity.stamp_or(asked));
            }
        }
    }

    fn reply_ok(&self, id: &Option<Value>, result: Value, tx: &mpsc::UnboundedSender<Message>) {
        if let Some(id) = id {
            send(tx, &Response::ok(id.clone(), result));
        }
    }
}

/// Who `link`'s game is logged in as: the one identity probe every account
/// consumer shares (`GameLink::live_identity`). An unknown half is absent,
/// and the stamp then falls back to what SFC told us.
async fn live_identity(link: &GameLink) -> Identity {
    let live = link.live_identity().await;
    Identity { player_id: live.social_id, player_name: live.name }
}

/// A server with its port open, not yet accepting.
pub struct BoundServer {
    listener: TcpListener,
    server: Arc<SfcServer>,
}

impl BoundServer {
    /// A handle for pushing gear at the creators this feed serves
    /// (`SfcServer::push_update`).
    ///
    /// `serve` consumes the server (it owns the accept loop for as long as the
    /// feed lives), so the host cannot keep the server itself — hence a handle
    /// taken BEFORE serving. Holding one keeps the shared state alive but
    /// starts nothing: a handle to a feed whose task has been aborted simply
    /// finds no connected clients and pushes nothing.
    pub fn handle(&self) -> Arc<SfcServer> {
        self.server.clone()
    }

    /// Serves until the future is dropped — and dropping it takes every open
    /// connection down with it: the connections live in a `JoinSet` owned
    /// here, not as detached tasks, so switching the feed off in Settings
    /// actually closes the creator's socket instead of only refusing new
    /// ones.
    pub async fn serve(self) -> std::io::Result<()> {
        let mut connections = tokio::task::JoinSet::new();
        loop {
            let (stream, peer) = self.listener.accept().await?;
            let server = self.server.clone();
            connections.spawn(async move {
                if let Err(e) = server.handle_connection(stream).await {
                    log::warn!("SFC connection {peer} ended: {e}");
                }
            });
            // Finished connections are reaped as they come so the set does
            // not grow with every reconnect the creator makes.
            while connections.try_join_next().is_some() {}
        }
    }
}

/// Champion rows → `{ championId: { slot: artifactId } }`, the shape SFC's
/// equip feed expects (outer keys are champion INSTANCE ids, string-encoded).
///
/// Built from the same `champions[].artifacts` slot-maps the champions packet
/// carries, so the two always agree — this one is simply sent more often.
/// Champions wearing nothing are left out rather than sent as empty maps.
fn equipped_by_hero(champions: &Value) -> serde_json::Map<String, Value> {
    let mut out = serde_json::Map::new();
    for champ in champions.as_array().into_iter().flatten() {
        let Some(id) = champ.get("id").and_then(Value::as_i64) else {
            continue;
        };
        let worn = champ.get("artifacts").and_then(Value::as_object);
        // A champion with an empty slot map contributes nothing — the feed is a
        // replacement, and an empty entry would say the same as absence.
        match worn {
            Some(slots) if !slots.is_empty() => {
                out.insert(id.to_string(), Value::Object(slots.clone()));
            }
            _ => {}
        }
    }
    out
}

/// One gear snapshot, as SFC's notifications carve it up.
struct Gear {
    /// Owned gear — the only pieces a sellfile may sell.
    artifacts: Vec<Value>,
    /// UNCLAIMED inbox rewards; not the account's yet.
    inbox: Vec<Value>,
    champions: Value,
    /// SFC's `lastUsed` rows; empty unless the host installed a source.
    last_used: Value,
    /// Whose gear this is — what the notifications get stamped with.
    identity: Identity,
}

/// The account a snapshot belongs to, as far as its source could say.
#[derive(Default, Clone)]
struct Identity {
    player_id: Option<String>,
    player_name: Option<String>,
}

impl Identity {
    /// The stamp for this snapshot: what the SOURCE says about itself, and
    /// only where it says nothing, what SFC asked for.
    ///
    /// Stamping with the served identity (rather than echoing SFC's) is the
    /// point: the creator files inbound gear under the account the stamp
    /// names, so an echo would file account B's vault under account A
    /// whenever the game happens to be on B. The served identity also lets a
    /// never-bound SFC account adopt its player id on first contact.
    fn stamp_or(&self, asked: &Stamp) -> Stamp {
        Stamp {
            player_id: self.player_id.clone().or_else(|| asked.player_id.clone()),
            player_name: self.player_name.clone().or_else(|| asked.player_name.clone()),
        }
    }
}

/// Carves one raw source — the bridge's reply or the store's cached copy of
/// it, which are the same shape — into the parts SFC's notifications carry.
///
/// `None` for a source holding NO gear at all. An empty snapshot is not a
/// fact to push: SFC imports it as an account owning nothing, which is
/// indistinguishable from a failed read, so the caller either tries the other
/// source or reports the emptiness as the error it probably is.
fn split_gear(raw_artifacts: &Value, raw_champions: &Value, identity: Identity) -> Option<Gear> {
    // UNCLAIMED inbox gear rides the reader's `inbox` flag and must NOT sit in
    // `artifacts`: a sellfile is a list of pieces to sell, and one still in the
    // inbox is not the account's to sell. SFC has its own channel.
    let (inbox, artifacts): (Vec<Value>, Vec<Value>) = gear_rows(raw_artifacts)
        .into_iter()
        .partition(|a| a.get("inbox").and_then(Value::as_bool).unwrap_or(false));
    if artifacts.is_empty() && inbox.is_empty() {
        return None;
    }
    let champions = roster_rows(raw_champions);
    Some(Gear { artifacts, inbox, champions, last_used: json!([]), identity })
}

/// Every gear row of one raw vault source — the bridge's `{"artifacts": […]}`
/// reply or the store's copy of it, or a bare row array. Empty when it holds
/// none. The one reading of that shape: the feed, `sfc_verdicts` and the
/// verdict check all take their rows here.
pub fn gear_rows(raw_artifacts: &Value) -> Vec<Value> {
    raw_artifacts.get("artifacts").unwrap_or(raw_artifacts).as_array().cloned().unwrap_or_default()
}

/// The champion rows of one raw roster source (`{"champions": […]}`), as a
/// JSON array — empty when the source holds none.
pub fn roster_rows(raw_champions: &Value) -> Value {
    raw_champions.get("champions").cloned().unwrap_or_else(|| json!([]))
}

impl Gear {
    /// The `artifacts` notification's params: the owned gear, each row as SFC
    /// must see it.
    fn artifacts_params(&self) -> Value {
        let rows: Vec<Value> = self.artifacts.iter().cloned().map(for_sfc).collect();
        json!({ "artifacts": rows })
    }

    /// The `champions` notification's params.
    fn champions_params(&self) -> Value {
        json!({ "champions": self.champions })
    }
}

/// The gear SFC is fed for one raw source, built by the feed's own code
/// (`split_gear`, `push_gear`'s params) — for a tool that has to show SFC
/// exactly what the feed would (`scripts/sfc-verdict-check.mjs`).
pub struct FeedSnapshot {
    /// The OWNED rows, raw: the source minus its unclaimed inbox gear, which
    /// SFC never judges.
    pub owned: Vec<Value>,
    /// The `artifacts` notification's params.
    pub artifacts: Value,
    /// The `champions` notification's params.
    pub champions: Value,
}

/// What `requestSfcSync` would send SFC for this source; `None` when it holds
/// no gear.
pub fn feed_snapshot(raw_artifacts: &Value, raw_champions: &Value) -> Option<FeedSnapshot> {
    let gear = split_gear(raw_artifacts, raw_champions, Identity::default())?;
    Some(FeedSnapshot {
        artifacts: gear.artifacts_params(),
        champions: gear.champions_params(),
        owned: gear.artifacts,
    })
}

/// Records which source answered and with how much — the one line that tells
/// a "the creator shows nothing" report apart from a "it shows the wrong
/// account" one.
fn log_gear(source: &str, gear: Gear) -> Gear {
    log::info!(
        "SFC sync from {source}: {} artifacts, {} inbox, {} champions",
        gear.artifacts.len(),
        gear.inbox.len(),
        gear.champions.as_array().map_or(0, Vec::len),
    );
    gear
}

/// One param off an inbound frame, matched the way the protocol promises:
/// **case-insensitively**.
///
/// SFC states that every param name — scalars and the collection keys alike —
/// is folded before it is read, so a sender "need not know or match the
/// preferred spelling". A client is therefore free to send `multiselect` or
/// `PlayerId`, and an exact-match lookup would read that as absent and
/// silently fall back to a default. The fast path is the canonical spelling,
/// which is what SFC actually sends; the scan is the fallback.
fn param<'a>(params: &'a Value, key: &str) -> Option<&'a Value> {
    if let Some(v) = params.get(key) {
        return Some(v);
    }
    params.as_object()?.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v)
}

/// One call to the decision library; `chances` adds the per-piece
/// improvement chance (opt-in: it costs several times the decision).
fn decide_raw(
    lib: &DecisionLib,
    document: &Value,
    artifacts: &[Value],
    champions: &Value,
    chances: bool,
) -> Result<crate::decide::DecideOutput, String> {
    // The library takes the document's TEXT as a JSON string value, while
    // `uploadSfcFile` delivers it as an inline OBJECT (and a retained copy is
    // stored the same way). Re-serialize rather than pass through: handed the
    // object, the library rejects the whole request with "expected a string"
    // and no gear is judged at all.
    let document_text = match document {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    };
    // The SAME normalization the feed gets, so the gear SFC imported and the
    // gear we judge are described identically — a verdict that disagreed with
    // the creator's own preview of the same sellfile is the one thing this
    // arrangement exists to prevent. `for_sfc` moves the mythical bonus onto
    // the single key both readers agree on; without it the library sums a
    // bonus the importer only ever read once.
    let for_library: Vec<Value> = artifacts.iter().cloned().map(for_sfc).collect();
    let input = json!({
        "sfc": document_text,
        "artifacts": for_library,
        "champions": champions.as_array().cloned().unwrap_or_default(),
        // Verdicts only. The merged ruleset is tens of megabytes we never
        // read, and improvement chance costs several times the decision
        // itself while changing no keep/sell answer — so it is asked for
        // only by `improvement_chances`, while the Gear page shows it.
        "rules": false,
        "improvementChances": chances,
    });
    lib.decide(&input.to_string()).map_err(|e| e.to_string())
}

/// Each piece's improvement chance (percent) under `document`, through the
/// same library call as `decide_gear` with the opt-in flag on. Run only
/// while the Gear page shows, filters or sorts by it.
pub fn improvement_chances(
    lib: &DecisionLib,
    document: &Value,
    artifacts: &[Value],
    champions: &Value,
) -> Result<std::collections::HashMap<i64, f64>, String> {
    let out = decide_raw(lib, document, artifacts, champions, true)?;
    // A piece no rule covers is listed with 0; it has no figure, not a 0% one.
    Ok(out
        .improvement_chances
        .into_iter()
        .filter(|c| c.has_matching_safeguard)
        .map(|c| (c.artifact_id, c.chance_percent))
        .collect())
}

/// Decides a vault from a `.sfc` document, through SFC's decision library.
///
/// A free function rather than a method so the Tauri layer can re-run a
/// retained document without a server: the Gear screen re-evaluates on every
/// sync epoch, and that path has gear and a library but no socket.
///
/// The artifact rows are handed over VERBATIM. They are already the exact
/// wire shape the library documents (the bridge returns them and the store
/// persists them unchanged), so this is a pass-through, not a re-encode.
pub fn decide_gear(
    lib: &DecisionLib,
    document: &Value,
    artifacts: &[Value],
    champions: &Value,
) -> Result<SellPreview, String> {
    let decided = decide_raw(lib, document, artifacts, champions, false)?;

    // The library answers per artifact id; the rest of each row (slot, set,
    // locked, …) stays ours, since the preview carries it for the UI.
    let rows: ArtifactsResponse =
        serde_json::from_value(json!({ "artifacts": artifacts })).map_err(|e| e.to_string())?;
    let by_id: std::collections::HashMap<i64, &crate::decide::DecidedPiece> =
        decided.verdicts.iter().map(|v| (v.artifact_id, v)).collect();

    let mut items = Vec::with_capacity(rows.artifacts.len());
    let (mut sell, mut keep, mut locked_conflicts) = (0usize, 0usize, 0usize);
    for a in &rows.artifacts {
        // A piece the library did not answer for is KEPT and marked
        // unmatched — the same conservative reading the `.hsf` route gives
        // gear it cannot account for. Never sell on silence.
        let found = by_id.get(&a.id);
        let kept = found.map(|v| v.keep).unwrap_or(true);
        let verdict = if kept { apply::Verdict::Keep } else { apply::Verdict::Sell };
        if kept {
            keep += 1;
        } else {
            sell += 1;
            if a.read_only {
                locked_conflicts += 1;
            }
        }
        items.push(apply::ItemVerdict {
            id: a.id,
            rule: found.and_then(|v| v.rule_name.clone()),
            matched: found.map(|v| v.matched).unwrap_or(false),
            slot: a.kind_id,
            set: a.set_kind_id,
            rank: a.rank_id,
            rarity: a.rarity_id,
            locked: a.read_only,
            verdict,
            safeguarded: found.map(|v| v.safeguarded).unwrap_or(false),
        });
    }
    Ok(SellPreview {
        total: rows.artifacts.len(),
        sell,
        keep,
        // A recipe document has no rule list to count; what it generated is
        // not a number the user is shown per-file, so report the pieces the
        // decision actually covered instead of a misleading 0.
        rule_count: decided.verdicts.len(),
        locked_conflicts,
        items,
    })
}

/// Tells the creator our NAME, and which optional features we implement.
///
/// We announce exactly one, `autoSellSupported`: it re-labels SFC's Gear
/// Inspector picker as **sell / view** and turns the `multiSelect` flag on
/// `selectArtifacts` into an instruction Mirror acts on — sell stages the
/// pieces in game, view opens the one piece and cancels any sell. That is a
/// feature we do implement, which is the bar for naming one.
///
/// `SfcFileAsSellfile` is always named: it REPLACES `uploadSellfile` rather
/// than adding to it — SFC sends one document or the other, never both — and
/// the `.sfc` recipe document is the only sellfile shape this app takes. A
/// compiled `.hsf` cannot express a safeguard rescue at all
/// (`cleanHsfForExport` strips the marker; `crate::decide` has the measure).
///
/// The NAME rides along when we have one, but the token list does NOT depend
/// on it: the list says which protocol we speak and the name is a label, so
/// an unnamed server still announces what it implements. Gating the list on
/// the label meant such a server announced nothing, and SFC fell back to
/// uploading a `.hsf` that no handler here answers.
///
/// Either way the packet carries no account stamp: it describes the client,
/// not an account, so it does not go through `notify`.
fn send_capabilities(tx: &mpsc::UnboundedSender<Message>, client_name: Option<&str>) {
    let mut params = json!({ "capabilities": [CAP_AUTO_SELL, CAP_SFC_DOCUMENT] });
    // Omitted rather than sent empty: SFC persists the last name it was told,
    // and a blank one would overwrite a good name with nothing.
    if let Some(name) = client_name {
        params["clientName"] = json!(name);
    }
    send(tx, &Notification::new("capabilities", params));
}

/// Pushes a full snapshot as the individual notifications SFC expects.
///
/// Each must arrive as its OWN no-`id` notification under its exact key — SFC
/// ignores the response to `requestSfcSync` entirely, so a single aggregate
/// reply loads nothing.
fn push_gear(tx: &mpsc::UnboundedSender<Message>, gear: &Gear, stamp: &Stamp) {
    let inbox: Vec<Value> = gear.inbox.iter().cloned().map(for_sfc).collect();
    notify(tx, "artifacts", gear.artifacts_params(), stamp);
    notify(tx, "champions", gear.champions_params(), stamp);
    // Unclaimed gear, in its own channel (empty when the inbox holds none —
    // SFC still needs the notification for a complete snapshot).
    notify(tx, "inboxArtifacts", json!({ "inboxArtifacts": inbox }), stamp);
    notify(tx, "lastUsed", json!({ "lastUsed": gear.last_used }), stamp);
    // The AUTHORITATIVE equip mapping. SFC used to derive equips from
    // `champions[].artifacts` alone, and this was skipped as redundant — but
    // SFC now consumes this feed instead, because `champions` is only re-sent
    // when a CHAMPION changes: moving gear between champions would otherwise
    // leave the creator showing a piece on the champion it has already left.
    // Each message REPLACES the mapping outright — an unequipped piece is
    // absent rather than reported as removed.
    notify(
        tx,
        "ArtifactByHeroID",
        json!({ "ArtifactByHeroID": equipped_by_hero(&gear.champions) }),
        stamp,
    );
}

/// One artifact row as SFC must see it.
///
/// The bridge emits the game's two mythical fields as they are: `mValue` is
/// `MythicalValue`, which is DEAD in live data (zero on every block of every
/// piece — 30,979 substats checked), and `rValue` is
/// `RarityBasedPowerUpValue`, the bonus a rarity-6 piece actually carries on
/// one of its lines. SFC's importer reads the mythical bonus from `mValue`
/// alone (`externalCommands.ts`: `s{n}mlvlid = stat.mValue`) and knows no
/// `rValue`, so every mythical line reached the creator without its bonus.
/// On this wire, `mValue` therefore carries the
/// LIVE bonus.
///
/// The lift MOVES the bonus — it zeroes `rValue` rather than leaving a copy
/// behind. The two readers of this row disagree about what a populated pair
/// means: SFC's TS importer takes `mValue` alone, while the decision library
/// SUMS `mValue + rValue` (`artifact_log.rs::mythical_raw`, which reconciles
/// the two producer spellings on the assumption that only ever ONE of them
/// is filled in). Copying satisfied the importer and broke that assumption,
/// so the same piece read one way on the feed and DOUBLE on any verdict —
/// measured on a live vault, 1,793 of 8,451 pieces (every Mythical one)
/// carrying substat bonuses up to +30 ATK, which is several thresholds wide.
/// Moving keeps exactly one field populated, so summing and reading-one-key
/// give the identical answer and a lifted row is safe to judge.
fn for_sfc(mut row: Value) -> Value {
    fn lift(block: &mut Value) {
        let Some(obj) = block.as_object_mut() else { return };
        let live = obj.get("rValue").and_then(Value::as_f64).unwrap_or(0.0);
        if live != 0.0 {
            obj.insert("mValue".into(), json!(live));
            obj.insert("rValue".into(), json!(0.0));
        }
    }
    if let Some(obj) = row.as_object_mut() {
        if let Some(p) = obj.get_mut("primary") {
            lift(p);
        }
        if let Some(a) = obj.get_mut("ascend") {
            lift(a);
        }
        if let Some(subs) = obj.get_mut("secondary").and_then(Value::as_array_mut) {
            subs.iter_mut().for_each(lift);
        }
    }
    row
}

fn notify(
    tx: &mpsc::UnboundedSender<Message>,
    method: &'static str,
    mut params: Value,
    stamp: &Stamp,
) {
    stamp.apply(&mut params);
    send(tx, &Notification::new(method, params));
}

/// An account identity on the wire: what SFC sends on `requestSfcSync` /
/// `uploadSellfile` (its active account, when bound), and what every pushed
/// notification carries (the account served — see `Identity::stamp_or`).
/// Absent fields are simply left off (SFC then attributes the data to its
/// active account).
#[derive(Default, Clone)]
struct Stamp {
    player_id: Option<String>,
    player_name: Option<String>,
}

impl Stamp {
    fn from_params(params: &Value) -> Self {
        let get = |k: &str| param(params, k).and_then(Value::as_str).map(str::to_owned);
        Stamp { player_id: get("playerId"), player_name: get("playerName") }
    }

    /// Inserts the present identity fields into a notification's params object.
    fn apply(&self, params: &mut Value) {
        let Some(obj) = params.as_object_mut() else {
            return;
        };
        if let Some(id) = &self.player_id {
            obj.insert("playerId".into(), Value::String(id.clone()));
        }
        if let Some(name) = &self.player_name {
            obj.insert("playerName".into(), Value::String(name.clone()));
        }
    }
}

fn send<T: serde::Serialize>(tx: &mpsc::UnboundedSender<Message>, payload: &T) {
    if let Ok(text) = serde_json::to_string(payload) {
        let _ = tx.send(Message::Text(text.into()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The equip feed mirrors `champions[].artifacts`, keyed by champion
    // INSTANCE id as a string — SFC coerces those keys with Number().
    #[test]
    fn equip_map_keys_on_champion_instance_id() {
        let champions = json!([
            { "id": 11, "typeId": 2066, "artifacts": { "1": 101, "5": 102 } },
            { "id": 12,  "typeId": 36,   "artifacts": { "3": 103 } },
        ]);
        let map = equipped_by_hero(&champions);
        assert_eq!(map.len(), 2);
        assert_eq!(map["11"]["1"], json!(101));
        assert_eq!(map["12"]["3"], json!(103));
        // Keyed by instance id, never the type id.
        assert!(!map.contains_key("2066"), "typeId must not key the map");
    }

    // A champion wearing nothing is ABSENT, not an empty object: the feed is
    // a whole-mapping replacement, so absence already says "nothing equipped".
    #[test]
    fn champions_wearing_nothing_are_omitted() {
        let champions = json!([
            { "id": 1, "artifacts": {} },
            { "id": 2 },
            { "id": 3, "artifacts": { "1": 500 } },
        ]);
        let map = equipped_by_hero(&champions);
        assert_eq!(map.keys().collect::<Vec<_>>(), vec!["3"]);
    }

    // Rows without a usable id are skipped rather than derailing the packet.
    #[test]
    fn rows_without_an_id_are_skipped() {
        let champions = json!([{ "artifacts": { "1": 5 } }, { "id": 9, "artifacts": { "2": 6 } }]);
        let map = equipped_by_hero(&champions);
        assert_eq!(map.keys().collect::<Vec<_>>(), vec!["9"]);
    }

    // The store's snapshot is the SAME raw wire shape the bridge returns —
    // `{"artifacts":[…]}` with kindId/rankId/primary on each row — which is
    // what lets the fallback feed SFC without a second normalization path.
    // Pinned against a row copied from the live store.
    #[test]
    fn the_stored_snapshot_is_the_wire_shape() {
        let stored = json!({ "artifacts": [{
            "id": 101, "kindId": 1, "rankId": 6, "rarityId": 6, "setKindId": 4,
            "level": 16, "ascendLevel": 2, "readOnly": false, "requiredFraction": 0,
            "primary": { "id": 1, "isAbsolute": 1, "level": 0, "statValue": 17523466567680u64,
                         "mValue": 0, "glyphValue": 0, "rValue": 0 },
            "secondary": []
        }] });
        // Deserializes through the very type the evaluator consumes.
        let parsed: crate::apply::ArtifactsResponse =
            serde_json::from_value(stored).expect("the stored shape is the wire shape");
        assert_eq!(parsed.artifacts.len(), 1);
        assert_eq!(parsed.artifacts[0].id, 101);
        assert_eq!(parsed.artifacts[0].kind_id, 1);
    }

    // `multiSelect` is read case-insensitively, as the protocol promises, and
    // an SFC too old to send it reads as VIEW — the half that only ever shows
    // a piece, so a missing flag can never put the game into sell mode.
    #[test]
    fn the_sell_flag_folds_case_and_defaults_to_view() {
        let sell = |v: Value| param(&v, "multiSelect").and_then(Value::as_bool).unwrap_or(false);
        assert!(sell(json!({ "multiSelect": true })), "the canonical spelling");
        assert!(sell(json!({ "multiselect": true })), "all lowercase");
        assert!(sell(json!({ "MultiSelect": true })), "capitalised");
        assert!(!sell(json!({ "multiSelect": false })), "view");
        assert!(!sell(json!({})), "absent is view, never sell");
    }

    // The `capabilities` packet names US and announces exactly the features
    // we implement. `autoSellSupported` is always in, because Mirror acts on
    // the sell/view flag it turns on.
    //
    // `SfcFileAsSellfile` is always in: it makes SFC send `uploadSfcFile`
    // INSTEAD of `uploadSellfile` (never both), and the recipe document is
    // the only sellfile shape this app takes.
    fn announced() -> Value {
        let (tx, mut rx) = mpsc::unbounded_channel();
        send_capabilities(&tx, Some("Rüstmeister"));
        let Message::Text(text) = rx.try_recv().expect("a packet was sent") else {
            panic!("the packet must be a text frame");
        };
        serde_json::from_str(&text).expect("valid JSON")
    }

    #[test]
    fn the_capabilities_packet_names_us_and_claims_only_what_we_implement() {
        let sent = announced();
        assert_eq!(sent["method"], "capabilities");
        assert_eq!(sent["params"]["clientName"], "Rüstmeister");
        assert_eq!(
            sent["params"]["capabilities"],
            json!([CAP_AUTO_SELL, CAP_SFC_DOCUMENT]),
            "announcing a token claims we IMPLEMENT it — and only these are"
        );
        // A NOTIFICATION: no `id`, so SFC expects no response to it.
        assert!(sent.get("id").is_none(), "capabilities is a notification");
        // It describes the CLIENT, not an account — no account stamp rides
        // along (`notify` would have added one).
        assert!(sent["params"].get("playerId").is_none());
        assert!(sent["params"].get("playerName").is_none());
    }

    // CAP_SFC_DOCUMENT is what makes SFC send the recipe document instead of a
    // compiled `.hsf`. Since it REPLACES `uploadSellfile` and this app has no
    // handler for that method, dropping the token would leave the creator
    // uploading something nothing here answers — every verdict lost.
    #[test]
    fn the_document_capability_is_always_announced() {
        let caps = announced()["params"]["capabilities"].clone();
        assert!(
            caps.as_array().is_some_and(|c| c.iter().any(|t| t == CAP_SFC_DOCUMENT)),
            "the .sfc document is the only sellfile shape this app takes"
        );
    }

    // END TO END: a real `requestSfcSync` frame through the real dispatch must
    // put `SfcFileAsSellfile` on the wire, FIRST.
    //
    // The two tests above call `send_capabilities` directly, so they prove the
    // packet's SHAPE and nothing about whether it is ever sent. This drives the
    // dispatcher the socket drives. Both halves matter: without the token SFC
    // uploads a compiled `.hsf` that this app has no handler for, and if the
    // packet arrived after the gear notifications the creator could act on a
    // capability set it had not been told about yet.
    #[tokio::test]
    async fn a_sync_request_announces_the_document_capability_before_anything_else() {
        let server =
            stored_only_server(vec![("um1", json!([]), json!([]))]).client_name("Rüstmeister");
        let (tx, mut rx) = mpsc::unbounded_channel();

        server
            .dispatch(
                &json!({ "jsonrpc": "2.0", "id": 1, "method": "requestSfcSync" }).to_string(),
                &tx,
            )
            .await;

        let frames: Vec<Value> = std::iter::from_fn(|| match rx.try_recv() {
            Ok(Message::Text(text)) => Some(serde_json::from_str(&text).expect("valid JSON")),
            _ => None,
        })
        .collect();

        let first = frames.first().expect("the sync answered with something");
        assert_eq!(first["method"], "capabilities", "we name ourselves FIRST");
        let caps = first["params"]["capabilities"].as_array().expect("a token list");
        assert!(
            caps.iter().any(|t| t == CAP_SFC_DOCUMENT),
            "without this token SFC uploads a .hsf, which this app cannot read: {caps:?}"
        );
        assert!(caps.iter().any(|t| t == CAP_AUTO_SELL));
    }

    // The capability set must not ride on whether we happen to have a NAME.
    // They are separate facts — one describes the protocol, the other is a
    // label — and a server built without a name would otherwise silently take
    // `.hsf` uploads it cannot judge.
    #[tokio::test]
    async fn the_capabilities_are_announced_even_unnamed() {
        let server = stored_only_server(vec![("um1", json!([]), json!([]))]);
        let (tx, mut rx) = mpsc::unbounded_channel();

        server
            .dispatch(
                &json!({ "jsonrpc": "2.0", "id": 1, "method": "requestSfcSync" }).to_string(),
                &tx,
            )
            .await;

        let announced = std::iter::from_fn(|| match rx.try_recv() {
            Ok(Message::Text(text)) => {
                Some(serde_json::from_str::<Value>(&text).expect("valid JSON"))
            }
            _ => None,
        })
        .find(|f| f["method"] == "capabilities");
        let packet = announced.expect("an unnamed server still announces what it implements");
        let caps = packet["params"]["capabilities"].as_array().expect("a token list");
        assert!(caps.iter().any(|t| t == CAP_SFC_DOCUMENT));
    }

    // The stamp names the account SERVED. What SFC asked for only fills
    // the gaps — echoing it outright would file account B's vault under
    // account A whenever the game happens to be on B.
    #[test]
    fn the_stamp_is_the_served_identity_and_sfc_fills_the_gaps() {
        let asked = Stamp { player_id: Some("um1".into()), player_name: Some("Asked".into()) };
        let served = Identity { player_id: Some("um2".into()), player_name: None };
        let stamp = served.stamp_or(&asked);
        assert_eq!(stamp.player_id.as_deref(), Some("um2"));
        assert_eq!(stamp.player_name.as_deref(), Some("Asked"));
        // A source that knows nothing about itself (the local placeholder
        // account) leaves SFC's own stamp intact.
        let unknown = Identity::default().stamp_or(&asked);
        assert_eq!(unknown.player_id.as_deref(), Some("um1"));
    }

    // The bonus MOVES: `rValue` is cleared, so exactly one key carries it.
    //
    // The decision library sums `mValue + rValue` while SFC's TS importer
    // reads `mValue` alone, and the sum is only correct because a block
    // populates one key or the other — never both. A lift that COPIED left
    // both filled, so every Mythical piece was judged with twice its bonus
    // (1,793 of 8,451 on a live vault) while the creator's own preview of
    // the same sellfile saw it once. This is the assertion that keeps the
    // two halves describing one piece the same way.
    #[test]
    fn the_lifted_bonus_leaves_no_copy_behind() {
        let row = json!({
            "id": 1, "rarityId": 6,
            "secondary": [{ "id": 5, "statValue": 90, "mValue": 0, "rValue": 4294967296u64 }],
        });
        let out = for_sfc(row);
        let block = &out["secondary"][0];
        assert_eq!(block["mValue"], json!(4294967296.0), "the bonus arrives under the read key");
        assert_eq!(block["rValue"], json!(0.0), "and nothing is left for the engine to sum twice");
        // What the library would compute, spelled out: one bonus, not two.
        let summed =
            block["mValue"].as_f64().unwrap_or(0.0) + block["rValue"].as_f64().unwrap_or(0.0);
        assert_eq!(summed, 4294967296.0, "mValue + rValue must equal the single live bonus");
    }

    // The mythical bonus reaches SFC under the key it reads (`mValue`),
    // lifted from the bridge's live `rValue`; lines without one keep their
    // (dead, zero) `mValue` and nothing else on the row moves. Only the pair
    // carrying a live bonus is rewritten — see
    // `the_lifted_bonus_leaves_no_copy_behind` for the clearing half.
    #[test]
    fn the_live_mythical_bonus_travels_as_m_value() {
        let row = json!({
            "id": 1, "rarityId": 6,
            "primary": { "id": 1, "statValue": 10, "mValue": 0, "rValue": 0 },
            "secondary": [
                { "id": 5, "statValue": 90, "mValue": 0, "rValue": 4294967296u64, "glyphValue": 7 },
                { "id": 3, "statValue": 80, "mValue": 0, "rValue": 0 }
            ]
        });
        let out = for_sfc(row);
        assert_eq!(out["secondary"][0]["mValue"], json!(4294967296.0));
        assert_eq!(out["secondary"][0]["glyphValue"], json!(7), "nothing else moves");
        assert_eq!(out["secondary"][1]["mValue"], json!(0));
        assert_eq!(out["primary"]["mValue"], json!(0));
        // A line with no live bonus is left exactly as it arrived: the lift
        // rewrites only the pair it actually moves.
        assert_eq!(out["secondary"][1]["rValue"], json!(0), "an untouched line keeps its rValue");
        assert_eq!(out["primary"]["rValue"], json!(0));
        // A row without stat blocks at all passes through untouched.
        assert_eq!(for_sfc(json!({ "id": 2 })), json!({ "id": 2 }));
    }

    /// A server wired to nothing but the store — `GameLink::new` opens no
    /// socket, and every test below pushes with `Source::Stored`, so no test
    /// here ever talks to a game.
    fn stored_only_server(snapshots: Vec<(&'static str, Value, Value)>) -> SfcServer {
        SfcServer::new(Arc::new(|_| GameLink::new("http://127.0.0.1:1")), None).stored_gear(
            Arc::new(move |wanted: Option<&str>| {
                // `None` asks for "whatever is most recent", which for a
                // fixture is simply the first entry.
                let (id, artifacts, champions) = match wanted {
                    Some(w) => snapshots.iter().find(|(id, ..)| *id == w)?,
                    None => snapshots.first()?,
                };
                Some(StoredSnapshot {
                    player_id: Some((*id).to_owned()),
                    player_name: None,
                    artifacts: artifacts.clone(),
                    champions: champions.clone(),
                })
            }),
        )
    }

    fn stamp(player_id: &str) -> Stamp {
        Stamp { player_id: Some(player_id.to_owned()), player_name: None }
    }

    /// Every notification method a drained channel carried, in order.
    fn methods(rx: &mut mpsc::UnboundedReceiver<Message>) -> Vec<String> {
        let mut out = Vec::new();
        while let Ok(Message::Text(text)) = rx.try_recv() {
            let v: Value = serde_json::from_str(&text).expect("valid JSON");
            out.push(v["method"].as_str().unwrap_or_default().to_owned());
        }
        out
    }

    fn one_piece(id: i64) -> Value {
        json!({ "artifacts": [{ "id": id, "kindId": 1, "rankId": 6, "rarityId": 6 }] })
    }

    // The point of the whole feature: a creator that synced once keeps
    // hearing about gear WITHOUT asking again. It gets the same five
    // notifications its own `requestSfcSync` would have answered with.
    #[tokio::test]
    async fn a_synced_creator_is_pushed_to_unasked() {
        let server = stored_only_server(vec![(
            "um1",
            one_piece(1),
            json!({ "champions": [{ "id": 7, "artifacts": { "1": 1 } }] }),
        )]);
        let (tx, mut rx) = mpsc::unbounded_channel();
        server.subscribe(&tx, stamp("um1"));
        server.push_update(Source::Stored).await;
        assert_eq!(
            methods(&mut rx),
            vec!["artifacts", "champions", "inboxArtifacts", "lastUsed", "ArtifactByHeroID"],
        );
    }

    // Nobody connected ⇒ nothing read and nothing sent. That is what lets the
    // account sync call this on every bulk write without thinking about it.
    #[tokio::test]
    async fn nothing_is_pushed_to_nobody() {
        let server = stored_only_server(vec![("um1", one_piece(1), json!({ "champions": [] }))]);
        let (tx, mut rx) = mpsc::unbounded_channel();
        // Registered and then dropped, exactly as a closed socket leaves it.
        server.subscribe(&tx, stamp("um1"));
        server.forget(&tx);
        server.push_update(Source::Stored).await;
        assert!(methods(&mut rx).is_empty(), "a forgotten connection is not a push target");
    }

    // A dropped RECEIVER (the creator's socket gone without a clean teardown)
    // is swept on the next push rather than being read for forever.
    #[tokio::test]
    async fn a_dead_connection_is_swept() {
        let server = stored_only_server(vec![("um1", one_piece(1), json!({ "champions": [] }))]);
        let (tx, rx) = mpsc::unbounded_channel();
        server.subscribe(&tx, stamp("um1"));
        drop(rx);
        server.push_update(Source::Stored).await;
        assert!(server.clients.lock().unwrap().is_empty(), "a closed sender is dropped");
    }

    // Each creator is served ITS OWN account and stamped with it. Pushing one
    // snapshot to everyone would file account B's vault under account A —
    // the same mistake `Identity::stamp_or` exists to prevent on the sync
    // path.
    #[tokio::test]
    async fn two_accounts_are_pushed_their_own_gear() {
        let server = stored_only_server(vec![
            ("um1", one_piece(11), json!({ "champions": [] })),
            ("um2", one_piece(22), json!({ "champions": [] })),
        ]);
        let (tx1, mut rx1) = mpsc::unbounded_channel();
        let (tx2, mut rx2) = mpsc::unbounded_channel();
        server.subscribe(&tx1, stamp("um1"));
        server.subscribe(&tx2, stamp("um2"));
        server.push_update(Source::Stored).await;

        let first = |rx: &mut mpsc::UnboundedReceiver<Message>| {
            let Ok(Message::Text(text)) = rx.try_recv() else { panic!("a packet was sent") };
            serde_json::from_str::<Value>(&text).expect("valid JSON")
        };
        let a = first(&mut rx1);
        assert_eq!(a["params"]["playerId"], json!("um1"));
        assert_eq!(a["params"]["artifacts"][0]["id"], json!(11));
        let b = first(&mut rx2);
        assert_eq!(b["params"]["playerId"], json!("um2"));
        assert_eq!(b["params"]["artifacts"][0]["id"], json!(22));
    }

    // Re-syncing (SFC switching account on its side) RE-TARGETS the existing
    // registration rather than adding a second one — otherwise a creator
    // would go on receiving its old account's gear beside its new.
    #[tokio::test]
    async fn re_syncing_retargets_instead_of_duplicating() {
        let server = stored_only_server(vec![
            ("um1", one_piece(11), json!({ "champions": [] })),
            ("um2", one_piece(22), json!({ "champions": [] })),
        ]);
        let (tx, mut rx) = mpsc::unbounded_channel();
        server.subscribe(&tx, stamp("um1"));
        server.subscribe(&tx, stamp("um2"));
        assert_eq!(server.clients.lock().unwrap().len(), 1, "one connection, one registration");
        server.push_update(Source::Stored).await;
        let Ok(Message::Text(text)) = rx.try_recv() else { panic!("a packet was sent") };
        let v: Value = serde_json::from_str(&text).expect("valid JSON");
        assert_eq!(v["params"]["playerId"], json!("um2"), "the newest sync wins");
    }

    // An account the store has never seen fails QUIETLY: a push nobody asked
    // for must not raise an error the creator would show as a toast, and the
    // other accounts' pushes must still go out.
    #[tokio::test]
    async fn an_unreadable_account_is_skipped_without_disturbing_the_rest() {
        let server = stored_only_server(vec![("um1", one_piece(11), json!({ "champions": [] }))]);
        let (known, mut known_rx) = mpsc::unbounded_channel();
        let (unknown, mut unknown_rx) = mpsc::unbounded_channel();
        server.subscribe(&known, stamp("um1"));
        server.subscribe(&unknown, stamp("um-nope"));
        server.push_update(Source::Stored).await;
        assert_eq!(methods(&mut known_rx).len(), 5, "the readable account is served");
        assert!(methods(&mut unknown_rx).is_empty(), "no error frame, no data");
    }

    // Anything that is not an array of rows yields an empty map, never a panic.
    #[test]
    fn a_non_array_payload_is_empty() {
        assert!(equipped_by_hero(&json!(null)).is_empty());
        assert!(equipped_by_hero(&json!({ "id": 1 })).is_empty());
    }

    // Owned gear and unclaimed inbox rewards go down SEPARATE channels: a
    // sellfile may only sell what the account actually owns.
    #[test]
    fn inbox_gear_is_split_out_of_the_sellable_set() {
        let gear = split_gear(
            &json!({ "artifacts": [
                { "id": 1 },
                { "id": 2, "inbox": true },
                { "id": 3, "inbox": false },
            ] }),
            &json!({ "champions": [{ "id": 9, "artifacts": { "1": 1 } }] }),
            Identity::default(),
        )
        .expect("the snapshot holds gear");
        assert_eq!(gear.artifacts.len(), 2, "id 2 is unclaimed, not owned");
        assert_eq!(gear.inbox.len(), 1);
        assert_eq!(gear.champions.as_array().map(Vec::len), Some(1));
    }

    // A source holding NOTHING answers None rather than an empty snapshot —
    // that is what lets `read_gear` try the store after a live read that
    // succeeded with zero rows (the game on its login screen), instead of
    // failing the sync with a good stored copy sitting right there.
    #[test]
    fn an_empty_source_is_no_answer_at_all() {
        assert!(split_gear(
            &json!({ "artifacts": [] }),
            &json!({ "champions": [] }),
            Identity::default()
        )
        .is_none());
        // A missing key and a wrong-typed one read the same way.
        assert!(split_gear(&json!({}), &json!({}), Identity::default()).is_none());
        assert!(split_gear(&json!(null), &json!(null), Identity::default()).is_none());
        assert!(
            split_gear(&json!({ "artifacts": "nope" }), &json!({}), Identity::default()).is_none()
        );
    }

    // Inbox-only is still gear: the creator gets the unclaimed channel even
    // when the vault itself is empty.
    #[test]
    fn an_inbox_only_snapshot_still_answers() {
        let gear = split_gear(
            &json!({ "artifacts": [{ "id": 1, "inbox": true }] }),
            &json!({}),
            Identity::default(),
        )
        .expect("unclaimed gear is gear");
        assert!(gear.artifacts.is_empty());
        assert_eq!(gear.inbox.len(), 1);
        // No roster in the source: an empty list, never a null SFC must parse.
        assert_eq!(gear.champions, json!([]));
    }

    #[test]
    fn only_this_app_and_this_pc_are_from_here() {
        for ok in ["http://asset.localhost", "http://localhost:1420", "https://tauri.localhost"] {
            assert!(from_here(Some(ok)), "{ok}");
        }
        for no in ["null", "https://evil.example", "https://localhost.evil.example", "file://"] {
            assert!(!from_here(Some(no)), "{no}");
        }
        assert!(from_here(None), "no browser");
    }

    #[tokio::test]
    async fn a_web_page_is_refused_and_a_file_only_where_allowed() {
        use tokio_tungstenite::tungstenite::client::IntoClientRequest;
        for (origin, outside, open) in [
            ("https://evil.example", true, false),
            ("null", false, false),
            ("null", true, true),
            ("http://asset.localhost", false, true),
        ] {
            let game = Arc::new(|_: Option<&str>| gamelink::GameLink::localhost(1));
            let bound = SfcServer::new(game, None).outside(move || outside).bind(0).await.unwrap();
            let port = bound.listener.local_addr().unwrap().port();
            let serving = tokio::spawn(bound.serve());
            let mut req = format!("ws://127.0.0.1:{port}/").into_client_request().unwrap();
            req.headers_mut().insert("origin", origin.parse().unwrap());
            let got = tokio_tungstenite::connect_async(req).await;
            assert_eq!(got.is_ok(), open, "{origin}, outside {outside}");
            serving.abort();
        }
    }
}
