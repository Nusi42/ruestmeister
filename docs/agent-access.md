# Agent access — the MCP server, the tool registry, the chat window

How an agent drives Rüstmeister.

## The shape

```
external agent ──MCP/HTTP──▶ src-tauri/src/agent.rs (axum, token, host check)
                                  │ emit AGENT_CALL_EVENT {id, method, params, elicit}
                                  ▼
                            main window: src/agentHost.tsx → src/agentTools.ts
                              ├─ read  → api.*, the decoded account
                              ├─ write → the one write path each (teamsSync, tagsSync, saveConfig)
                              └─ game  → ask the human first, then api.executeEquip …
                                  │ invoke agent_reply {id, result | error}
                                  ▼
                            agent.rs resolves the pending request
chat window (src/chat/) ── invoke agent_call → the SAME event to the main window
   └─ Web Worker: WebLLM (src/chat/webllm.ts) — also serves /v1/chat/completions
```

- **Rust is a transport.** `agent.rs` binds `127.0.0.1:<ports.agent>` when
  `config.agent.enabled` is on (bound at boot and re-applied on every config
  save, like the creator's feed), speaks MCP Streamable HTTP (`/mcp`) and an
  OpenAI-shaped door to the chat window's model (`/v1/chat/completions`,
  `/v1/models`). It holds a map of pending tickets and forwards every
  `tools/list` / `tools/call` to the main window as one event.
- **The registry is `src/agentTools.ts`**, in the main window, because that is
  where the app's semantics are (the optimizer model, the queue, teams, the
  confirm dialog). `agentHost.tsx` (mounted once in the shell) builds a
  `ToolCtx` from the live app per call and answers with `agent_reply`.
- **The chat window is a client of the same door** (`api.agentCall`), never a
  second implementation. It is a second Tauri window off the same bundle
  (`main.tsx` mounts `ChatApp` for the `chat` label, or `?window=chat` in a
  browser), built with the main window's `data_directory` so the two share
  the webview cache the model weights live in.

## Security

Localhost is not authentication. Every request carries a bearer token made
on this machine (`agent_token`, shown on the Settings card); `Host` must be
a loopback name; an `Origin` that is not loopback is refused. The token is
in `[agent]` of the config and never travels in a profile bundle
(`profile::shareable_config` drops the section).

## Risk classes

Each tool declares `risk`, and the dispatcher gates it BEFORE `run` — a tool
never asks by itself:

| risk | switch on the card | what happens |
|---|---|---|
| `read` | the main switch | runs |
| `write` | "Change my data" | runs; a `destructive` one first asks the AGENT'S client when it can be asked (MCP elicitation), and proceeds when it cannot (ask there, not here) |
| `game` | "Act in the game" | ALWAYS asks a human: the client when it can be asked, else the app's own confirm dialog in the main window |

A `game` or `destructive` tool states its `question(args, ctx)`. The player
reads it, so it is catalog text (`agentAsk.*`) in the app's language, with
champion, team, place and relic names where the tool has them. Whether a
client can be asked is known from its `initialize` capabilities, per
session, and rides on the call as `elicit`; a call that may ask is served as
an SSE stream so the server can push `elicitation/create` mid-call and take
the answer on a later POST.

`bridge.inspect` is `read` behind a fourth switch ("Raw bridge reads"),
checked in Rust as well as in the registry. There is no raw bridge write.

## Adding a tool

One entry in `TOOLS` in `src/agentTools.ts`: `area`, `tier` (`core` is in
`tools/list`; `extended` is reached through `ruestmeister.tools` /
`ruestmeister.call`), `risk`, `describe`, `input` (a literal JSON schema — the
same object the MCP client sees and the local model's constrained answer is
built from), `run`. Return a string, or `{ header, rows }` and let `shape()`
page it (`page`, `fields` are handled for every row tool). Text past the
result budget is cut, except from a `whole` tool: one whose answer is a JSON
document another tool takes back (`teams.battle` → `teams.setBattle`), since
half a document cannot be sent back. Model-facing text
is English and lives here; what the USER reads about a tool comes from the
catalog in the surface that shows it.

**Two generic reads** sit beside the per-subject tools, so a question the
registry did not foresee is still one call: `data.query` is a structured
filter/sort/select over the account's flat tables (`TABLE_FIELDS`), which a
small model can emit under the constrained schema; `data.eval` runs a
JSONata expression over the same tables for counts, averages and joins.
JSONata is pure (no I/O exists in the language), and the evaluation is
time- and depth-capped (`EVAL_TIMEOUT_MS`, `EVAL_MAX_DEPTH`) — a runaway
loop is its only risk. Nothing here runs code; that stays deliberate.

**The guard**: `npm run check:tools` (gates the build) holds three hops —
every Rust command has an `api.*` wrapper; every `api.*` function is used by
a tool or listed in `AGENT_EXEMPT` with a reason; every export of `src/actions/` is used by a tool. A new `api.*`
function or action without a tool fails the build. The residual the guard
cannot see is a UI feature that is neither — the review question "where is
its tool?" covers it. A feature lands with its tool.

## The chat

`src/chat/`: `store.ts` (one JSON per chat under the work folder's `chats/`,
not in the profile bundle; `decodeChat` is THE loader), `models.ts` (a
curated slice of MLC's list in four tiers, fit badge from the user's "my GPU
has … GB"), `webllm.ts` (the one place `@mlc-ai/web-llm` is spoken; the
engine runs in `llmWorker.ts`), `apiProvider.ts` (the OpenAI-shaped API
brain — OpenAI, OpenRouter, Ollama, LM Studio — through Rust's
`llm_request`, so the key in `agent.api_key` never enters the webview),
`loop.ts` (the turn), `ChatApp.tsx`.

The brain in charge when the window closed comes back on the next open by
itself (`LAST_MODEL_KEY` in the webview's storage): a local model is
reloaded from the cache, never downloaded unasked; the API from its saved
settings. Unloading by hand forgets it.

The chat is offered by its own switch (`agent.ai_chat`, off by default): it
reaches the app through the `agent_call` command, never through the MCP
socket, so it needs no open port. The permission switches gate the chat
and outside agents alike.

The turn is **schema mode**: the model answers with one JSON object under a
constrained schema — `{ say }` or `{ call }` from an enum of the focus's
tools — then a second constrained pass fills the arguments under the tool's
own input schema. Output parses by construction, which is what makes a 1B
model usable (the API brain rides its server's `json_schema`, falling back
to `json_object` plus the schema in words). A model trained for tool calls
goes **native** instead (`NativeCompletion`): the focus's tools ride on the
request in OpenAI's `tools` shape and the answer's `tool_calls` carries the
arguments, one request per step. WebLLM gets it only for the ids MLC lists
as function-calling (`toolUse: "native"` in `models.ts`, the engine throws
`tools` at any other, and writes the tool-calling system prompt itself, so
ours travels as the first user turn — a custom system message beside
`tools` is refused); the API brain always tries it first and settles on
schema mode after one refusal, and so does a local model that refuses. Small windows are the design
point: the focus narrows the tool list, results are dense rows capped at
`RESULT_BUDGET`, old results travel as one-line stubs (`ruestmeister.recall`
brings one back from `Chat.results`), and once the transcript passes
`BRIEF_AT` of the window the model writes a six-line brief that replaces
every message but the last few (`maybeBrief`). The prompt is trimmed to the
window before every request; token counts are estimated at four characters
each.

A tool may answer with a picture (`ToolImage`; `game.screenshot` does,
through Rust's `game_screenshot`: PrintWindow on the game's window, a
screen copy when that comes back blank, halved past 1280px, PNG). MCP gets
an image block; the chat shows it on the tool card, and the model gets the
caption.

## Testing

- Playwright: `agent-access.spec.ts` drives the door with
  `emitTauriEvent(page, AGENT_CALL_EVENT, …)` and reads the answer off the
  invoke log; `chat-window.spec.ts` opens `/?window=chat` (headless Chromium
  has no WebGPU, which is the "this PC can't run a local model" path).
- Rust: `agent.rs` unit tests (token shape, message key, chat id rule).
- By hand, in the real app: switch the card on, `Copy setup for Claude Code`,
  run it, ask for `app.status`. The chat: pick a Light model, download,
  ask "which champions are level 60".
- Without a client, with curl (verified on the dev build: door,
  auth refusals, a bridge-online read, and `game.screenshot` through
  elicitation; WebGPU in WebView2 152 ran the 360M model). `initialize`
  with `capabilities.elicitation: {}` answers `Mcp-Session-Id`; send it on
  every later POST with `Accept: application/json, text/event-stream`. A
  `tools/call` that may ask streams SSE: the first event is
  `elicitation/create` with an id like `"e9"`; POST
  `{"jsonrpc":"2.0","id":"e9","result":{"action":"accept","content":{"confirm":true}}}`
  on the same session (202) and the stream then carries the result. To
  drive the app's own windows, the visual pass's CDP port works
  (`docs/testing.md`); both windows load the same URL, so pick a page by
  what it shows (a `New chat` button is the chat window), not by its URL.
