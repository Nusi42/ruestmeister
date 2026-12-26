#!/usr/bin/env node
// A picture of every list you pick from and every dialog frame, written to
// `test-results/menus/`. Reviewing what a new surface LOOKS like is then a
// glance rather than a build-and-click — the way this rework was reviewed.
//
// It drives `tests/playwright/pick-surfaces.spec.ts` against the mocked
// backend, so it costs no game and no Rust build. The same spec asserts the
// row anatomy on an ordinary `npm run test:e2e`; the env var below is what
// makes it also SAVE the pictures.
import { spawnSync } from "node:child_process";

const r = spawnSync("npx playwright test pick-surfaces.spec.ts --project=chromium", {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, PICK_SHOTS: "1" },
});
if (r.status === 0) console.log("\nScreenshots written to test-results/menus/");
process.exit(r.status ?? 1);
