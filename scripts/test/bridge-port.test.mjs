// The one way the scripts ask the bridge (scripts/bridge-port.mjs).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

import { bridgeGet, bridgeRead, membersOf } from "../bridge-port.mjs";

test("a bridge read carries its params, leaves out the empty ones and throws on an error", async (t) => {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const error = url.pathname === "/broken" ? "null or missing" : undefined;
    res.end(JSON.stringify({ path: url.pathname, query: [...url.searchParams], error }));
  });
  await new Promise((done) => {
    server.listen(0, done);
  });
  const argv = process.argv;
  process.argv = [...argv, "--port", String(server.address().port)];
  t.after(() => {
    process.argv = argv;
    server.close();
  });

  const params = { path: "A.#0/b & c", form: 0, dialog: null, more: undefined };
  const sent = {
    path: "/read",
    query: [
      ["path", "A.#0/b & c"],
      ["form", "0"],
    ],
  };
  assert.deepEqual(await bridgeGet("/read", params), sent);
  assert.deepEqual(await bridgeRead("/read", params), sent);
  assert.equal((await bridgeGet("/broken")).error, "null or missing");
  await assert.rejects(bridgeRead("/broken", { path: "X" }), /broken.*X.*null or missing/);
});

test("the members of an inspect answer read by name", () => {
  assert.deepEqual(membersOf({ members: [{ name: "Length", value: 2 }] }), { Length: 2 });
  assert.deepEqual(membersOf({}), {});
});
