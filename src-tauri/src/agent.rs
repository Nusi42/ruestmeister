//! Agent access — the MCP server, and the OpenAI-compatible door to the chat
//! window's local model. Both on ONE port (`ports.agent`), `127.0.0.1` only,
//! OFF by default (`[agent]` in the config; `docs/agent-access.md`).
//!
//! This module is a TRANSPORT. It owns no tool: the registry lives in the
//! main window (`src/agentTools.ts`), because that is where the app's
//! semantics already are, and this side forwards each request to it as one
//! event and waits for `agent_reply`. The chat window is a second client of
//! the same door (`agent_call`), never a second implementation — and it is
//! the one webview that hosts a model, so `/v1/chat/completions` is forwarded
//! THERE the same way.
//!
//! Wire: MCP Streamable HTTP. A request is one JSON-RPC object
//! per POST; the answer is plain JSON — except a `tools/call` from a client
//! that can be ASKED (it declared the `elicitation` capability), which is
//! served as an SSE stream so the server can push an `elicitation/create`
//! request mid-call and receive the answer on a later POST. That is how a
//! game action is confirmed in the agent's own client; a client that cannot
//! be asked gets the app's own dialog instead (the webview decides — it is
//! told `elicit` with every call).
//!
//! Security: localhost is not authentication — any page in any browser can
//! POST to a local port — so every request carries a bearer token generated
//! on this machine, `Host` must be a loopback name (DNS rebinding), and an
//! `Origin` that is not loopback is refused (a browser sent it).

use crate::app_events::{AGENT_CALL_EVENT, AGENT_CHAT_EVENT};
use crate::ConfigState;
use appconfig::err_msg;
use appconfig::{app_messages, UiMsg};
use axum::{
    body::Bytes,
    extract::State as AxState,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware::Next,
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{get, post},
    Router,
};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager, State};
use tokio::sync::{mpsc, oneshot};
use tokio_stream::{wrappers::ReceiverStream, StreamExt};

/// The MCP revision this server speaks. A client asking for an older one is
/// answered with this anyway: the parts used here (initialize, tools, and
/// elicitation) are the same in the revision before it.
const PROTOCOL_VERSION: &str = "2025-06-18";
/// The main window's label (tauri.conf.json gives it no other).
pub(crate) const MAIN_WINDOW: &str = "main";
pub(crate) use appconfig::CHAT_WINDOW;
/// How long a call may wait on a webview. Long, because a game action waits
/// for a HUMAN — the confirm dialog, or the client's elicitation prompt —
/// and a minute of hesitation is not a fault; and a play-ahead by a plan
/// with BEST in it decides every turn of ours with its time per turn, so
/// 40 moves of a Hydra take over ten minutes.
const WEBVIEW_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// The session id header, spelled as the spec does (matched case-insensitively
/// on the way in, `HeaderMap` sees to that).
const SESSION_HEADER: &str = "mcp-session-id";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/// Managed once. `running` is the bound server (or nothing); `shared` is what
/// the request handlers and the commands both reach.
pub(crate) struct AgentState {
    running: tokio::sync::Mutex<Option<Running>>,
    shared: Arc<Shared>,
}

impl Default for AgentState {
    fn default() -> Self {
        Self { running: tokio::sync::Mutex::new(None), shared: Arc::new(Shared::default()) }
    }
}

struct Running {
    port: u16,
    task: tauri::async_runtime::JoinHandle<()>,
}

#[derive(Default)]
struct Shared {
    next_id: AtomicU64,
    /// Calls waiting on a webview, by the ticket the event carried.
    pending: Mutex<HashMap<u64, Pending>>,
    /// MCP sessions: id → whether that client can be asked (elicitation).
    sessions: Mutex<HashMap<String, bool>>,
    /// Questions put to a client, awaiting its answer, by JSON-RPC id.
    elicit: Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>,
    /// The model the chat window reports as loaded (`/v1/models`).
    model: Mutex<Option<String>>,
    /// A copy of the configured token, so the guard never takes the config
    /// lock on the request path.
    token: Mutex<String>,
    /// Why the last bind failed, for the Settings card. `None` = it did not.
    error: Mutex<Option<UiMsg>>,
}

struct Pending {
    done: oneshot::Sender<Result<Value, String>>,
    /// The request's SSE stream when it is served as one — where an
    /// elicitation request, or a streamed chat's chunks, are pushed.
    stream: Option<mpsc::Sender<Value>>,
}

#[derive(Clone)]
struct Ctx {
    app: tauri::AppHandle,
    shared: Arc<Shared>,
}

/// One webview round trip: emit `event` to `window` with the ticketed
/// payload, wait for `agent_reply`. Errors are already sentences for the
/// caller (a message key as JSON, the way `appconfig::err_msg` does it).
async fn ask_webview(
    ctx: &Ctx,
    window: &str,
    event: &str,
    payload: impl FnOnce(u64) -> Value,
    stream: Option<mpsc::Sender<Value>>,
) -> Result<Value, String> {
    if ctx.app.get_webview_window(window).is_none() {
        return Err(err_msg(app_messages::AGENT_NO_WINDOW));
    }
    let id = ctx.shared.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    let (tx, rx) = oneshot::channel();
    ctx.shared.pending.lock().unwrap().insert(id, Pending { done: tx, stream });
    if let Err(e) = ctx.app.emit_to(window, event, payload(id)) {
        ctx.shared.pending.lock().unwrap().remove(&id);
        return Err(e.to_string());
    }
    match tokio::time::timeout(WEBVIEW_TIMEOUT, rx).await {
        Ok(Ok(answer)) => answer,
        _ => {
            ctx.shared.pending.lock().unwrap().remove(&id);
            Err(err_msg(app_messages::AGENT_NO_WINDOW))
        }
    }
}

/// 32 hex characters from the OS's randomness — a token, or a session id.
fn random_hex() -> String {
    let mut buf = [0u8; 16];
    // `getrandom` failing is a platform without a randomness source; the
    // process cannot do better than the clock then, and says so.
    if getrandom::fill(&mut buf).is_err() {
        log::warn!("no OS randomness — token seeded from the clock");
        let t = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        buf.copy_from_slice(&t.to_le_bytes());
    }
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

/// Brings the server in line with the config: off = closed, on = bound on
/// the configured port (rebound when the port moved). Called at boot and
/// after every config save, like the creator's feed.
pub(crate) async fn apply(app: &tauri::AppHandle) {
    let (enabled, port, token) = {
        let cfg = app.state::<ConfigState>();
        let c = cfg.config.lock().unwrap();
        (c.agent.enabled, c.ports.agent, c.agent.token.clone())
    };
    let state = app.state::<AgentState>();
    *state.shared.token.lock().unwrap() = token.clone();
    let mut running = state.running.lock().await;
    if !enabled || token.is_empty() {
        if let Some(old) = running.take() {
            old.task.abort();
            let _ = old.task.await;
            log::info!("agent endpoint closed (was port {})", old.port);
        }
        *state.shared.error.lock().unwrap() = None;
        return;
    }
    let alive = running.as_ref().is_some_and(|r| r.port == port && !r.task.inner().is_finished());
    if alive {
        return;
    }
    if let Some(old) = running.take() {
        old.task.abort();
        let _ = old.task.await;
    }
    match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
        Ok(listener) => {
            let ctx = Ctx { app: app.clone(), shared: state.shared.clone() };
            let task = tauri::async_runtime::spawn(async move {
                if let Err(e) = axum::serve(listener, router(ctx)).await {
                    log::warn!("agent endpoint stopped: {e}");
                }
            });
            *running = Some(Running { port, task });
            *state.shared.error.lock().unwrap() = None;
            log::info!("agent endpoint listening on 127.0.0.1:{port}");
        }
        Err(e) => {
            log::warn!("agent endpoint could not bind port {port}: {e}");
            *state.shared.error.lock().unwrap() =
                Some(UiMsg::new(app_messages::AGENT_PORT_TAKEN).with("port", port));
        }
    }
}

fn router(ctx: Ctx) -> Router {
    Router::new()
        .route("/mcp", post(mcp_post).get(mcp_get).delete(mcp_delete))
        .route("/v1/chat/completions", post(chat_completions))
        .route("/v1/models", get(models))
        .layer(axum::middleware::from_fn_with_state(ctx.clone(), guard))
        .with_state(ctx)
}

/// Token, Host and Origin, on every route. See the module doc for why each.
async fn guard(AxState(ctx): AxState<Ctx>, req: axum::extract::Request, next: Next) -> Response {
    let h = req.headers();
    let loopback = |v: &HeaderValue| {
        v.to_str().ok().is_some_and(|s| {
            let s = s.strip_prefix("http://").or_else(|| s.strip_prefix("https://")).unwrap_or(s);
            let host = s.split('/').next().unwrap_or("").rsplit_once(':').map_or(s, |(h, _)| h);
            matches!(host, "127.0.0.1" | "localhost" | "[::1]" | "::1")
        })
    };
    if let Some(origin) = h.get(header::ORIGIN) {
        if !loopback(origin) {
            return (StatusCode::FORBIDDEN, "origin refused").into_response();
        }
    }
    if !h.get(header::HOST).is_some_and(loopback) {
        return (StatusCode::FORBIDDEN, "host refused").into_response();
    }
    let token = ctx.shared.token.lock().unwrap().clone();
    let given = h
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    if token.is_empty() || given != token {
        return (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Bearer")],
            "a bearer token is required — copy it from Rüstmeister's Settings",
        )
            .into_response();
    }
    next.run(req).await
}

// ---------------------------------------------------------------------------
// MCP
// ---------------------------------------------------------------------------

fn rpc_ok(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn rpc_err(id: Value, code: i64, message: impl Into<String>) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message.into() } })
}

fn json_response(status: StatusCode, v: Value) -> Response {
    (status, [(header::CONTENT_TYPE, "application/json")], v.to_string()).into_response()
}

/// A stream of JSON-RPC messages as SSE events, ending when the sender goes.
fn sse_of(rx: mpsc::Receiver<Value>) -> Response {
    let stream = ReceiverStream::new(rx).map(|v| {
        // `[DONE]` is the OpenAI stream's own terminator and must go out as
        // bare text; everything else is one JSON object per event.
        Ok::<_, std::convert::Infallible>(match v {
            Value::String(s) if s == "[DONE]" => Event::default().data(s),
            v => Event::default().data(v.to_string()),
        })
    });
    Sse::new(stream).keep_alive(KeepAlive::default()).into_response()
}

async fn mcp_post(AxState(ctx): AxState<Ctx>, headers: HeaderMap, body: Bytes) -> Response {
    let msg: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                rpc_err(Value::Null, -32700, format!("parse error: {e}")),
            )
        }
    };
    if msg.is_array() {
        return json_response(
            StatusCode::BAD_REQUEST,
            rpc_err(Value::Null, -32600, "batches are not supported; send one message per POST"),
        );
    }
    let session = headers.get(SESSION_HEADER).and_then(|v| v.to_str().ok()).map(str::to_owned);
    let Some(method) = msg.get("method").and_then(Value::as_str).map(str::to_owned) else {
        // No method: the client is ANSWERING one of our elicitation requests.
        if let Some(id) = msg.get("id") {
            let key = id.to_string();
            if let Some(tx) = ctx.shared.elicit.lock().unwrap().remove(&key) {
                let answer = match msg.get("error") {
                    Some(e) => Err(e.to_string()),
                    None => Ok(msg.get("result").cloned().unwrap_or(Value::Null)),
                };
                let _ = tx.send(answer);
            }
        }
        return StatusCode::ACCEPTED.into_response();
    };
    let Some(id) = msg.get("id").cloned() else {
        // A notification (`notifications/initialized`, cancelled, …): taken
        // note of, nothing to answer.
        return StatusCode::ACCEPTED.into_response();
    };
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    match method.as_str() {
        "initialize" => {
            let can_ask = params
                .get("capabilities")
                .and_then(|c| c.get("elicitation"))
                .is_some_and(|e| !e.is_null());
            let sid = random_hex();
            ctx.shared.sessions.lock().unwrap().insert(sid.clone(), can_ask);
            let version = ctx.app.package_info().version.to_string();
            let result = json!({
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": { "name": crate::app_product_name(&ctx.app), "version": version },
                "instructions": "Rüstmeister is a desktop companion for Raid: Shadow Legends. \
                    Results are compact rows (id|name|…) with a page cursor; ask for the \
                    next page rather than guessing. Actions in the game always ask the \
                    player first.",
            });
            (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, HeaderValue::from_static("application/json")),
                    (
                        header::HeaderName::from_static(SESSION_HEADER),
                        HeaderValue::from_str(&sid).unwrap_or(HeaderValue::from_static("")),
                    ),
                ],
                rpc_ok(id, result).to_string(),
            )
                .into_response()
        }
        "ping" => json_response(StatusCode::OK, rpc_ok(id, json!({}))),
        "tools/list" | "tools/call" => {
            let can_ask = method == "tools/call"
                && session
                    .as_deref()
                    .and_then(|s| ctx.shared.sessions.lock().unwrap().get(s).copied())
                    .unwrap_or(false);
            let payload = {
                let method = method.clone();
                let params = params.clone();
                move |ticket: u64| json!({ "id": ticket, "method": method, "params": params, "elicit": can_ask })
            };
            if !can_ask {
                return match ask_webview(&ctx, MAIN_WINDOW, AGENT_CALL_EVENT, payload, None).await {
                    Ok(result) => json_response(StatusCode::OK, rpc_ok(id, result)),
                    Err(e) => json_response(StatusCode::OK, rpc_err(id, -32603, e)),
                };
            }
            // Served as a stream: the call may need to ask the client
            // something before it can finish (see `agent_elicit`).
            let (tx, rx) = mpsc::channel::<Value>(16);
            let ctx2 = ctx.clone();
            let push = tx.clone();
            tauri::async_runtime::spawn(async move {
                let answer =
                    ask_webview(&ctx2, MAIN_WINDOW, AGENT_CALL_EVENT, payload, Some(push)).await;
                let _ = tx
                    .send(match answer {
                        Ok(result) => rpc_ok(id, result),
                        Err(e) => rpc_err(id, -32603, e),
                    })
                    .await;
            });
            sse_of(rx)
        }
        other => {
            json_response(StatusCode::OK, rpc_err(id, -32601, format!("method not found: {other}")))
        }
    }
}

/// A standalone GET opens a server-push stream in the spec. This server only
/// ever speaks inside a request, so there is nothing to open.
async fn mcp_get() -> Response {
    StatusCode::METHOD_NOT_ALLOWED.into_response()
}

async fn mcp_delete(AxState(ctx): AxState<Ctx>, headers: HeaderMap) -> Response {
    if let Some(sid) = headers.get(SESSION_HEADER).and_then(|v| v.to_str().ok()) {
        ctx.shared.sessions.lock().unwrap().remove(sid);
    }
    StatusCode::OK.into_response()
}

// ---------------------------------------------------------------------------
// OpenAI-compatible door to the chat window's model
// ---------------------------------------------------------------------------

async fn chat_completions(AxState(ctx): AxState<Ctx>, body: Bytes) -> Response {
    let request: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                json!({ "error": { "message": format!("invalid JSON: {e}"), "type": "invalid_request_error" } }),
            )
        }
    };
    if ctx.app.get_webview_window(CHAT_WINDOW).is_none()
        || ctx.shared.model.lock().unwrap().is_none()
    {
        return json_response(
            StatusCode::SERVICE_UNAVAILABLE,
            json!({ "error": { "message": "open Rüstmeister's chat window and load a model first", "type": "server_error" } }),
        );
    }
    let streaming = request.get("stream").and_then(Value::as_bool).unwrap_or(false);
    let payload = move |ticket: u64| json!({ "id": ticket, "request": request });
    if !streaming {
        return match ask_webview(&ctx, CHAT_WINDOW, AGENT_CHAT_EVENT, payload, None).await {
            Ok(v) => json_response(StatusCode::OK, v),
            Err(e) => json_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({ "error": { "message": e, "type": "server_error" } }),
            ),
        };
    }
    let (tx, rx) = mpsc::channel::<Value>(64);
    let ctx2 = ctx.clone();
    let push = tx.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = ask_webview(&ctx2, CHAT_WINDOW, AGENT_CHAT_EVENT, payload, Some(push)).await
        {
            let _ = tx.send(json!({ "error": { "message": e } })).await;
        }
        let _ = tx.send(Value::String("[DONE]".into())).await;
    });
    sse_of(rx)
}

async fn models(AxState(ctx): AxState<Ctx>) -> Response {
    let data: Vec<Value> = ctx
        .shared
        .model
        .lock()
        .unwrap()
        .iter()
        .map(|m| json!({ "id": m, "object": "model", "owned_by": "ruestmeister" }))
        .collect();
    json_response(StatusCode::OK, json!({ "object": "list", "data": data }))
}

// ---------------------------------------------------------------------------
// Commands — the webviews' side of the door
// ---------------------------------------------------------------------------

/// A webview's answer to a ticketed call. `error` wins when both are given.
#[tauri::command]
pub(crate) fn agent_reply(
    state: State<'_, AgentState>,
    id: u64,
    result: Option<Value>,
    error: Option<String>,
) {
    if let Some(p) = state.shared.pending.lock().unwrap().remove(&id) {
        let _ = p.done.send(match error {
            Some(e) => Err(e),
            None => Ok(result.unwrap_or(Value::Null)),
        });
    }
}

/// One streamed chunk of a chat answer, ahead of the closing `agent_reply`.
/// Dropped without complaint when the request was not streamed.
#[tauri::command]
pub(crate) async fn agent_reply_chunk(
    state: State<'_, AgentState>,
    id: u64,
    chunk: Value,
) -> Result<(), String> {
    let tx = state.shared.pending.lock().unwrap().get(&id).and_then(|p| p.stream.clone());
    if let Some(tx) = tx {
        let _ = tx.send(chunk).await;
    }
    Ok(())
}

/// Asks the CLIENT behind call `id` a question (MCP elicitation) and waits
/// for its answer — `{ action: accept|decline|cancel, content }`. Only for a
/// call that arrived with `elicit: true`; anything else has no channel to
/// ask on and gets an error, which the webview treats as "ask here instead".
#[tauri::command]
pub(crate) async fn agent_elicit(
    state: State<'_, AgentState>,
    id: u64,
    message: String,
    schema: Value,
) -> Result<Value, String> {
    let Some(tx) = state.shared.pending.lock().unwrap().get(&id).and_then(|p| p.stream.clone())
    else {
        return Err(err_msg(app_messages::AGENT_CANNOT_ASK));
    };
    let rpc_id = format!("e{}", state.shared.next_id.fetch_add(1, Ordering::Relaxed) + 1);
    let (answer_tx, answer_rx) = oneshot::channel();
    state
        .shared
        .elicit
        .lock()
        .unwrap()
        .insert(Value::String(rpc_id.clone()).to_string(), answer_tx);
    let request = json!({
        "jsonrpc": "2.0",
        "id": rpc_id,
        "method": "elicitation/create",
        "params": { "message": message, "requestedSchema": schema },
    });
    if tx.send(request).await.is_err() {
        return Err(err_msg(app_messages::AGENT_GONE));
    }
    match tokio::time::timeout(WEBVIEW_TIMEOUT, answer_rx).await {
        Ok(Ok(answer)) => answer,
        _ => Err(err_msg(app_messages::AGENT_NO_ANSWER)),
    }
}

/// The chat window driving the app: the same door an MCP client uses, with
/// nothing to elicit on — a game action then asks in the main window.
#[tauri::command]
pub(crate) async fn agent_call(
    app: tauri::AppHandle,
    state: State<'_, AgentState>,
    method: String,
    params: Value,
) -> Result<Value, String> {
    let ctx = Ctx { app, shared: state.shared.clone() };
    ask_webview(
        &ctx,
        MAIN_WINDOW,
        AGENT_CALL_EVENT,
        move |ticket| json!({ "id": ticket, "method": method, "params": params, "elicit": false }),
        None,
    )
    .await
}

/// The chat window saying which model it holds — what `/v1/models` lists,
/// and what gates `/v1/chat/completions`. `None` on unload and on close.
#[tauri::command]
pub(crate) fn agent_set_model(state: State<'_, AgentState>, model: Option<String>) {
    *state.shared.model.lock().unwrap() = model;
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentStatus {
    listening: bool,
    port: u16,
    /// Why it is not listening when it should be; null otherwise.
    error: Option<UiMsg>,
    /// Whether the chat window is open, and what it holds.
    chat_open: bool,
    model: Option<String>,
}

#[tauri::command]
pub(crate) async fn agent_status(
    app: tauri::AppHandle,
    state: State<'_, AgentState>,
) -> Result<AgentStatus, String> {
    let running = state.running.lock().await;
    let listening = running.as_ref().is_some_and(|r| !r.task.inner().is_finished());
    let port = running
        .as_ref()
        .map(|r| r.port)
        .unwrap_or_else(|| app.state::<ConfigState>().config.lock().unwrap().ports.agent);
    Ok(AgentStatus {
        listening,
        port,
        error: state.shared.error.lock().unwrap().clone(),
        chat_open: app.get_webview_window(CHAT_WINDOW).is_some(),
        model: state.shared.model.lock().unwrap().clone(),
    })
}

/// The token, made when there is none yet — or made afresh on `regenerate`,
/// which every connected client must then be told. Saved to the config and
/// applied to the running server at once.
#[tauri::command]
pub(crate) async fn agent_token(
    app: tauri::AppHandle,
    cfg: State<'_, ConfigState>,
    regenerate: bool,
) -> Result<String, String> {
    let token = {
        let mut c = cfg.config.lock().unwrap();
        if regenerate || c.agent.token.is_empty() {
            c.agent.token = random_hex();
            c.save(&cfg.path).map_err(appconfig::cannot_save)?;
        }
        c.agent.token.clone()
    };
    apply(&app).await;
    Ok(token)
}

/// A raw `/inspect` read by game path — the one bridge surface an agent may
/// reach directly, behind its own switch (checked HERE as well as in the
/// registry: the switch is the user's, so the backend holds it too).
#[tauri::command]
pub(crate) async fn bridge_inspect(
    cfg: State<'_, ConfigState>,
    link: State<'_, crate::GameLink>,
    path: String,
) -> Result<Value, String> {
    if !cfg.config.lock().unwrap().agent.allow_bridge_inspect {
        return Err(err_msg(app_messages::AGENT_GAME_READS_OFF));
    }
    link.fetch_raw("/inspect", &[("path", &path)]).await.map_err(appconfig::link_rejection)
}

// ---------------------------------------------------------------------------
// The chat's API brain, and the game's picture
// ---------------------------------------------------------------------------

/// One OpenAI-shaped chat request to the API the config names, with its key
/// — made HERE so the key never enters the webview. The body is the chat's
/// own (model, messages, response_format); the answer is the API's JSON.
#[tauri::command]
pub(crate) async fn llm_request(cfg: State<'_, ConfigState>, body: Value) -> Result<Value, String> {
    let (url, key) = {
        let c = cfg.config.lock().unwrap();
        (c.agent.api_url.trim().trim_end_matches('/').to_string(), c.agent.api_key.clone())
    };
    if url.is_empty() {
        return Err(err_msg(app_messages::AGENT_NO_MODEL));
    }
    let client =
        reqwest::Client::builder().timeout(Duration::from_secs(180)).build().map_err(api_failed)?;
    let mut req = client.post(format!("{url}/chat/completions")).json(&body);
    if !key.is_empty() {
        req = req.bearer_auth(&key);
    }
    let res = req.send().await.map_err(api_failed)?;
    let status = res.status();
    let text = res.text().await.map_err(api_failed)?;
    if !status.is_success() {
        let head: String = text.chars().take(400).collect();
        return Err(api_failed(format!("{status}: {head}")));
    }
    serde_json::from_str(&text).map_err(appconfig::internal)
}

/// The chat API failed: the transport's or the server's own text rides
/// inside as evidence.
fn api_failed(error: impl std::fmt::Display) -> String {
    UiMsg::new(app_messages::AGENT_API_FAILED).with("error", error).into_rejection()
}

/// A PNG of the game's window, base64 — what `game.screenshot` hands an
/// agent. The window is often parked off-screen or minimized, and a D3D
/// swap chain does not always answer `PrintWindow`, so this restores and
/// foregrounds it first and falls back to a plain screen copy when the
/// printed frame comes back blank — the same recipe as
/// `scripts/game-screenshot.ps1`, in-process.
#[tauri::command]
pub(crate) async fn game_screenshot(
    link: tauri::State<'_, gamelink::GameLink>,
) -> Result<String, String> {
    let pid = autopilot::launcher::own_game(&link)
        .map_err(|e| e.rejection())?
        .ok_or_else(|| err_msg(app_messages::GAME_NOT_RUNNING))?;
    tauri::async_runtime::spawn_blocking(move || capture_game_window(pid))
        .await
        .map_err(appconfig::internal)?
        .map(|png| {
            use base64::Engine;
            base64::engine::general_purpose::STANDARD.encode(png)
        })
}

#[cfg(not(windows))]
fn capture_game_window(_pid: u32) -> Result<Vec<u8>, String> {
    Err(err_msg(app_messages::SCREENSHOT_WINDOWS_ONLY))
}

#[cfg(windows)]
fn capture_game_window(pid: u32) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        SRCCOPY,
    };
    use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClientRect, SetForegroundWindow, ShowWindow, SW_RESTORE,
    };
    /// `PW_RENDERFULLCONTENT` — asks DWM for the composed frame, which is what
    /// a hardware-rendered window actually shows.
    const PW_RENDERFULLCONTENT: PRINT_WINDOW_FLAGS = PRINT_WINDOW_FLAGS(2);
    /// Frames wider than this are halved before encoding: an agent reads the
    /// screen, it does not need every pixel, and the base64 crosses a JSON
    /// wire.
    const MAX_WIDTH: i32 = 1280;

    let raw = injector::visible_window(pid).ok_or_else(|| err_msg(app_messages::GAME_NO_WINDOW))?;
    let hwnd = HWND(raw as *mut std::ffi::c_void);
    unsafe {
        let _ = ShowWindow(hwnd, SW_RESTORE);
        let _ = SetForegroundWindow(hwnd);
        std::thread::sleep(Duration::from_millis(300));
        let mut rect = RECT::default();
        GetClientRect(hwnd, &mut rect).map_err(appconfig::internal)?;
        let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
        if w <= 0 || h <= 0 {
            return Err(err_msg(app_messages::GAME_NO_WINDOW));
        }
        let hdc_win = GetDC(Some(hwnd));
        let hdc_mem = CreateCompatibleDC(Some(hdc_win));
        let bmp = CreateCompatibleBitmap(hdc_win, w, h);
        let old = SelectObject(hdc_mem, bmp.into());
        let read = |buf: &mut Vec<u8>| {
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            GetDIBits(
                hdc_mem,
                bmp,
                0,
                h as u32,
                Some(buf.as_mut_ptr() as *mut _),
                &mut info,
                DIB_RGB_COLORS,
            )
        };
        let mut buf = vec![0u8; (w * h * 4) as usize];
        let printed = PrintWindow(hwnd, hdc_mem, PW_RENDERFULLCONTENT).as_bool();
        let mut lines = if printed { read(&mut buf) } else { 0 };
        // A blank print (all one colour) is the swap-chain case: copy the
        // screen where the window stands instead. `||` short-circuits, so a
        // print that already failed never pays for the full-buffer scan.
        let blank = lines == 0 || buf.as_chunks::<4>().0.iter().all(|px| px[..3] == buf[..3]);
        if blank {
            let _ = BitBlt(hdc_mem, 0, 0, w, h, Some(hdc_win), 0, 0, SRCCOPY);
            lines = read(&mut buf);
        }
        SelectObject(hdc_mem, old);
        let _ = DeleteObject(bmp.into());
        let _ = DeleteDC(hdc_mem);
        ReleaseDC(Some(hwnd), hdc_win);
        if lines == 0 {
            return Err(err_msg(app_messages::SCREENSHOT_FAILED));
        }
        // BGRA → RGB, halved while wider than the cap.
        let step = if w > MAX_WIDTH { 2 } else { 1 };
        let (ow, oh) = ((w / step) as usize, (h / step) as usize);
        let mut rgb = Vec::with_capacity(ow * oh * 3);
        for y in 0..oh {
            for x in 0..ow {
                let i = ((y * step as usize) * w as usize + x * step as usize) * 4;
                rgb.extend_from_slice(&[buf[i + 2], buf[i + 1], buf[i]]);
            }
        }
        let mut png = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut png, ow as u32, oh as u32);
            enc.set_color(png::ColorType::Rgb);
            enc.set_depth(png::BitDepth::Eight);
            let mut writer = enc.write_header().map_err(appconfig::internal)?;
            writer.write_image_data(&rgb).map_err(appconfig::internal)?;
        }
        Ok(png)
    }
}

// ---------------------------------------------------------------------------
// The chat window
// ---------------------------------------------------------------------------

/// Opens the chat window, or brings the open one forward. It
/// shares the main window's webview cache ([`crate::open_second_window`]):
/// the downloaded model weights live there, and a second profile would
/// download them again.
///
/// `async` ON PURPOSE (a white window nothing could close). A
/// sync command runs on the main thread, and on Windows the webview's
/// creation waits on that very thread's event loop — the window came up
/// with no webview in it and the loop was stuck behind the command. An
/// async command runs off the main thread and the loop is free to finish
/// the job.
#[tauri::command]
pub(crate) async fn chat_open(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(CHAT_WINDOW) {
        return crate::bring_forward(&w);
    }
    crate::open_second_window(
        &app,
        CHAT_WINDOW,
        "index.html".into(),
        (960.0, 720.0),
        (640.0, 480.0),
    )
}

/// Where chats are kept: one JSON file per chat under the work folder. Not
/// in the profile bundle: a chat quotes account data
/// and whatever the user pasted, and the bundle is built from the store and
/// the config, never by sweeping a folder.
///
/// Not created here: the folder follows the configured work folder, so it is
/// made by the first save that finds it missing (see [`chat_save`]), and a
/// list or delete of a folder that is not there yet simply has nothing in it.
fn chats_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(crate::profile::work_dir(app)
        .ok_or_else(|| err_msg(app_messages::PROFILE_NO_STORAGE))?
        .join("chats"))
}

/// A chat id is the file name, so it must be one: hex and dashes only.
fn chat_file(app: &tauri::AppHandle, id: &str) -> Result<std::path::PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err(err_msg(app_messages::CHAT_BAD_ID));
    }
    Ok(chats_dir(app)?.join(format!("{id}.json")))
}

/// Every chat, whole — the frontend keeps them small (results are capped
/// when stored) and lists from the same read.
#[tauri::command]
pub(crate) fn chat_list(app: tauri::AppHandle) -> Result<Vec<Value>, String> {
    let dir = chats_dir(&app)?;
    let mut out = Vec::new();
    let entries = match std::fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(out),
        Err(e) => return Err(e.to_string()),
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().is_some_and(|e| e == "json") {
            if let Ok(text) = std::fs::read_to_string(&path) {
                if let Ok(v) = serde_json::from_str::<Value>(&text) {
                    out.push(v);
                }
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub(crate) fn chat_save(app: tauri::AppHandle, id: String, doc: Value) -> Result<(), String> {
    let path = chat_file(&app, &id)?;
    // Atomic, and the folder is made by the first save that finds it missing.
    // A finished turn and a focus change can save the same chat at once; the
    // shared writer stages each in a temp file of its own.
    appconfig::write_atomic(&path, doc.to_string().as_bytes()).map_err(appconfig::cannot_save)
}

#[tauri::command]
pub(crate) fn chat_delete(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let path = chat_file(&app, &id)?;
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// A fresh chat id, from the same randomness as the token.
#[tauri::command]
pub(crate) fn chat_new_id() -> String {
    random_hex()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_are_hex_and_distinct() {
        let a = random_hex();
        let b = random_hex();
        assert_eq!(a.len(), 32);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }

    #[test]
    fn a_missing_window_answers_with_the_message_key() {
        // The sentence an MCP client reads inside its error is a message KEY
        // rendered by the UI, never English chosen here.
        let e = err_msg(app_messages::AGENT_NO_WINDOW);
        assert!(e.contains(app_messages::AGENT_NO_WINDOW));
    }

    #[test]
    fn chat_ids_are_file_names() {
        assert!("abc-123".chars().all(|c| c.is_ascii_hexdigit() || c == '-'));
        assert!(!"../x".chars().all(|c| c.is_ascii_hexdigit() || c == '-'));
    }
}
