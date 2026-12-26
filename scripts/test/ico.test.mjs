import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { icoEntries, mergeIco } from "../lib/ico.mjs";

/** An .ico of plain bytes: `fill` in every picture. */
function ico(widths, fill) {
  const head = Buffer.from([0, 0, 1, 0, widths.length, 0]);
  let at = 6 + 16 * widths.length;
  const entries = widths.map((w) => {
    const e = Buffer.alloc(16);
    e[0] = w % 256;
    e.writeUInt32LE(w, 8);
    e.writeUInt32LE(at, 12);
    at += w;
    return e;
  });
  return Buffer.concat([head, ...entries, ...widths.map((w) => Buffer.alloc(w, fill))]);
}

test("the small sizes come from one icon, the large ones from the other", () => {
  const sizes = [32, 16, 48, 256];
  const got = icoEntries(mergeIco(ico(sizes, 1), ico(sizes, 2), 48));
  assert.deepEqual(
    got.map((e) => [e.width, e.data.length, e.data[0]]),
    [
      [32, 32, 1],
      [16, 16, 1],
      [48, 48, 1],
      [256, 256, 2],
    ],
  );
});

test("the app's icon holds the sizes Windows asks for", () => {
  const app = readFileSync(new URL("../../src-tauri/icons/icon.ico", import.meta.url));
  const widths = icoEntries(app).map((e) => e.width);
  for (const w of [16, 24, 32, 48, 256]) assert.ok(widths.includes(w), `${w} px`);
});
