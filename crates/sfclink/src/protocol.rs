//! JSON-RPC 2.0 envelope for the SellfileCreator WebSocket protocol.
//!
//! SFC is the client; Rüstmeister is the server (RSL Helper's role). SFC sends
//! requests (`requestSfcSync`, `uploadSfcFile`, `selectArtifacts`); Rüstmeister
//! answers and pushes notifications (`artifacts`, `champions`,
//! `inboxArtifacts`, `lastUsed`, `ArtifactByHeroID`, `selectRule`).

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const JSONRPC: &str = "2.0";

/// A parsed inbound frame: either a request (has `id`) or a notification.
#[derive(Debug, Deserialize)]
pub struct Incoming {
    #[serde(default)]
    pub id: Option<Value>,
    pub method: String,
    #[serde(default)]
    pub params: Value,
}

/// A success response to a request.
#[derive(Debug, Serialize)]
pub struct Response {
    pub jsonrpc: &'static str,
    pub id: Value,
    pub result: Value,
}

impl Response {
    pub fn ok(id: Value, result: Value) -> Self {
        Self { jsonrpc: JSONRPC, id, result }
    }
}

/// An error response.
#[derive(Debug, Serialize)]
pub struct ErrorResponse {
    pub jsonrpc: &'static str,
    pub id: Value,
    pub error: RpcError,
}

#[derive(Debug, Serialize)]
pub struct RpcError {
    pub code: i32,
    pub message: String,
}

impl ErrorResponse {
    pub fn new(id: Value, code: i32, message: impl Into<String>) -> Self {
        Self { jsonrpc: JSONRPC, id, error: RpcError { code, message: message.into() } }
    }
}

/// A server-push notification (no id).
#[derive(Debug, Serialize)]
pub struct Notification {
    pub jsonrpc: &'static str,
    pub method: &'static str,
    pub params: Value,
}

impl Notification {
    pub fn new(method: &'static str, params: Value) -> Self {
        Self { jsonrpc: JSONRPC, method, params }
    }
}

// JSON-RPC standard error codes.
pub const METHOD_NOT_FOUND: i32 = -32601;
pub const INVALID_PARAMS: i32 = -32602;
pub const INTERNAL_ERROR: i32 = -32603;

// ---------------------------------------------------------------------------
// Capability tokens
// ---------------------------------------------------------------------------

/// SFC's sell/view selection mode, announced in the `capabilities` packet.
///
/// With this named, SFC stops presenting its Gear Inspector's picker as
/// "multi/single select" and presents it as **sell / view** instead, capping
/// view mode at one piece. It reports the state through the `multiSelect`
/// flag already on `selectArtifacts` — sell = `true`, view = `false` — so the
/// wire gains no param, only a meaning: the flag stops being a hint about how
/// the user picked and becomes an INSTRUCTION about what to do with the pick.
pub const CAP_AUTO_SELL: &str = "autoSellSupported";

/// The `.sfc` RECIPE DOCUMENT instead of a compiled `.hsf`, announced in the
/// `capabilities` packet.
///
/// Always named: it REPLACES `uploadSellfile` (SFC sends one document or the
/// other, never both) and the recipe document is the only sellfile shape this
/// app takes. A `.hsf` is lossy in the one way that spends gear —
/// `cleanHsfForExport` strips the `__source: "safeguards"` marker, so a piece
/// a safeguard RESCUED from a selling rule is indistinguishable from one
/// nothing protected (`crate::decide` has the measure).
pub const CAP_SFC_DOCUMENT: &str = "SfcFileAsSellfile";
