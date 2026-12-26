#!/usr/bin/env node
// The game's pictures are not in this repository: they live in the local pack,
// which anybody makes with `npm run art:sync` (scripts/lib/local-pack.mjs).
// Fails on a tracked picture outside the places that hold our own.
//
//   node scripts/check-art.mjs

import { execFileSync } from "node:child_process";

const PICTURE = /\.(png|jpe?g|webp|gif|svg|ico|icns|bmp|avif|dds|tga)$/i;

/** Where our own pictures are, and what they are. */
export const OWN = {
  "docs/media/": "the README's banner and screenshots",
  "src-tauri/icons/": "the app icon (scripts/gen-banner.mjs)",
  "public/app-icon.png": "the app icon, for the page",
  "src/assets/no-set.svg": "our symbol for gear without a set",
};

export const strangers = (files) =>
  files.filter((f) => PICTURE.test(f) && !Object.keys(OWN).some((own) => f.startsWith(own)));

if (process.argv[1]?.endsWith("check-art.mjs")) {
  const files = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 1 << 26 });
  const found = strangers(files.split("\n"));
  if (found.length) {
    console.error(`check:art: ${found.length} picture(s) that are not ours to publish:`);
    for (const f of found.slice(0, 20)) console.error(`  ${f}`);
    console.error("The game's go into the local pack; one of our own wants a line in OWN.");
    process.exit(1);
  }
  console.log("check:art: clean");
}
