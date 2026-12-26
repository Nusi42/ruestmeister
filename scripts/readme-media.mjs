#!/usr/bin/env node
// The README's pictures, written to `docs/media/`: the app's main pages
// (one of them in German) on a made-up demo account.
//
// It drives `tests/playwright/readme-shots.spec.ts` against the mocked
// backend, so it costs no game, no Rust build and no real account — the
// account is `tests/playwright/demo-account.ts`, invented from the game's own
// champion and set data. The env var below is what makes the spec run at
// all; an ordinary `npm run test:e2e` skips it. Review every picture before
// committing it.
import { spawnSync } from "node:child_process";

const r = spawnSync("npx playwright test readme-shots.spec.ts --project=chromium", {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, README_SHOTS: "1" },
});
if (r.status === 0) console.log("\nPictures written to docs/media/");
process.exit(r.status ?? 1);
