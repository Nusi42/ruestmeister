import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { OWN, strangers } from "../check-art.mjs";

test("a picture outside our own places is found, whatever its case", () => {
  assert.deepEqual(
    strangers([
      "src/assets/sets/5.webp",
      "src/x/A.PNG",
      "docs/media/banner.svg",
      "src-tauri/icons/icon.ico",
      "src/assets/no-set.svg",
      "src/icons.tsx",
    ]),
    ["src/assets/sets/5.webp", "src/x/A.PNG"],
  );
});

test("every place of our own exists", () => {
  for (const place of Object.keys(OWN)) assert.ok(existsSync(place), place);
});
