#!/usr/bin/env node
// Calls ONE tool of the app's agent server (docs/agent-access.md) from the
// shell — the MCP door on `ports.agent`, token from the config's `[agent]` —
// and prints the result's text. The rig for driving the APP, not the bridge,
// in a check: play a team by its plan, read the fight, list the archive.
//
//   node scripts/agent-call.mjs <tool> ['{"json":"args"}'] [--yes]
//   node scripts/agent-call.mjs tools/list
//
// A tool that acts in the game asks the player first. Without --yes this
// client cannot be asked, so the question shows in the app's own window and
// waits there; with --yes the client declares MCP elicitation and answers
// YES itself — the same one word every script here that changes the account
// takes (bridge-port.mjs `confirmWrite`).

import { request } from "node:http";
import { Readable } from "node:stream";
import { APP_CONSTS, configuredInt, configuredString } from "./bridge-port.mjs";

const [tool, rawArgs] = process.argv.slice(2).filter((a) => a !== "--yes");
const YES = process.argv.includes("--yes");
if (!tool) throw new Error("usage: agent-call.mjs <tool> ['{json args}'] [--yes]");
const args = rawArgs ? JSON.parse(rawArgs) : {};

const token = configuredString("agent", "token");
if (!token)
  throw new Error("no [agent] token in config.toml — enable the agent server in Settings");
const port = configuredInt("ports", "agent") ?? APP_CONSTS.DEFAULT_AGENT_PORT;
const BASE = `http://127.0.0.1:${port}/mcp`;

const headers = {
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
};
// node:http, not fetch: fetch gives up on a reply whose headers take over
// 300 s, and a long play-ahead (battle.rollout with a BEST plan) takes longer.
const post = (msg, session) =>
  new Promise((resolve, reject) => {
    const body = JSON.stringify({ jsonrpc: "2.0", ...msg });
    const req = request(
      BASE,
      {
        method: "POST",
        agent: false,
        headers: {
          ...(session ? { ...headers, "mcp-session-id": session } : headers),
          "content-length": Buffer.byteLength(body),
        },
      },
      (res) =>
        resolve(
          new Response(
            res.statusCode === 202 || res.statusCode === 204 ? null : Readable.toWeb(res),
            {
              status: res.statusCode,
              headers: Object.entries(res.headers).flatMap(([k, v]) =>
                v == null ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, String(x)]),
              ),
            },
          ),
        ),
    );
    req.on("error", reject);
    req.end(body);
  });

const init = await post({
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: YES ? { elicitation: {} } : {},
    clientInfo: { name: "agent-call.mjs", version: "1" },
  },
});
const session = init.headers.get("mcp-session-id");
await post({ method: "notifications/initialized" }, session);

const call =
  tool === "tools/list"
    ? { id: 2, method: "tools/list", params: {} }
    : { id: 2, method: "tools/call", params: { name: tool, arguments: args } };
const res = await post(call, session);

/** The call's reply: one JSON object, or an SSE stream that may first ask. */
async function reply() {
  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) return res.json();
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error("the stream ended without a result");
    buf += dec.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf("\n\n")) >= 0) {
      const event = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const data = event
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("\n");
      if (!data) continue;
      const msg = JSON.parse(data);
      if (msg.method === "elicitation/create") {
        console.error(`asked: ${msg.params?.message} — answering yes (--yes)`);
        await post(
          { id: msg.id, result: { action: "accept", content: { confirm: true } } },
          session,
        );
        continue;
      }
      if (msg.id === call.id) return msg;
    }
  }
}

const out = await reply();
await fetch(BASE, { method: "DELETE", headers: { ...headers, "mcp-session-id": session } });
if (out.error) {
  console.error(`error: ${out.error.message ?? JSON.stringify(out.error)}`);
  process.exit(1);
}
const r = out.result;
if (r?.isError) process.exitCode = 1;
if (r?.content) for (const c of r.content) console.log(c.text ?? JSON.stringify(c));
else if (r?.tools) for (const t of r.tools) console.log(`${t.name}\t${t.description ?? ""}`);
else console.log(JSON.stringify(r, null, 1));
