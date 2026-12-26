import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { MAY, oldNames } from "../check-old-name.mjs";

test("the old name is found in any case, except where it may stand", () => {
  assert.deepEqual(
    oldNames([
      ["src/a.ts", 1, "// RSLPLAY_TRACE"],
      ["src/a.ts", 2, 'const x = "rslpLAy";'],
      ["README.md", 3, "cd rslpLAy"],
      ["src/takeOver.tsx", 6, 'const old = "rslplay.";'],
    ]).map((f) => f.split(": ")[0]),
    ["src/a.ts:1", "src/a.ts:2", "README.md:3"],
  );
});

test("every exception names a file that exists", () => {
  for (const f of Object.keys(MAY)) assert.ok(existsSync(f), f);
});
