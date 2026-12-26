import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { stagedResources, standIns } from "../rust-ready.mjs";

test("a missing bundled file gets an empty stand-in, a built one stays", () => {
  const dir = mkdtempSync(join(tmpdir(), "ruestmeister-ready-"));
  try {
    const names = stagedResources({
      bundle: {
        resources: { "../LICENSE": "LICENSE.txt", "resources/a.dll": "a", "resources/b.dll": "b" },
      },
    });
    assert.deepEqual(names, ["resources/a.dll", "resources/b.dll"]);
    mkdirSync(join(dir, "resources"));
    writeFileSync(join(dir, "resources/a.dll"), "built");
    assert.deepEqual(standIns(dir, names), ["resources/b.dll"]);
    assert.equal(readFileSync(join(dir, "resources/a.dll"), "utf8"), "built");
    assert.equal(readFileSync(join(dir, "resources/b.dll"), "utf8"), "");
    assert.deepEqual(standIns(dir, names), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
