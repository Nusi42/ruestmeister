import { test } from "node:test";
import assert from "node:assert/strict";
import { datedProse } from "../check-dates.mjs";

test("a date or an asker tag in a comment fails; a date the code holds anywhere passes", () => {
  const found = datedProse([
    ["a.ts", "// measured 2026-06-01 on the board"],
    ["b.ts", 'const since = "2026-07-04"; // the season starts 2026-07-04'],
    ["c.rs", "/// why it waits (user report: it lagged)"],
    ["d.md", "The release of 2026-03-01 shipped it."],
    ["e.json", '  "_note": "probed 2026-04-02",'],
    ["f.json", '  "__data": "2026-05-10",'],
  ]);
  assert.deepEqual(found, [
    "a.ts:1: 2026-06-01",
    "c.rs:1: (user report",
    "d.md:1: 2026-03-01",
    "e.json:1: 2026-04-02",
  ]);
});
