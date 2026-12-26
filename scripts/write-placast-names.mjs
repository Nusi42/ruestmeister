#!/usr/bin/env node
// Writes the champion names of the hero corpus as plaCast's private patterns:
// plaCast (the submodule) must never commit one, and its commit guard reads
// them from `~/.config/placast/champion-names.txt`, outside every repository.
// Run by `npm run game:refresh` after `dump-heroes.mjs`, so a game update
// brings new names along. `PLACAST_NAMES_FILE` writes elsewhere.
//
//   node scripts/write-placast-names.mjs
//
// One case-sensitive pattern per name of four letters or more (shorter ones
// are ordinary words too often). A name after a `/` is part of a path, such as
// a shader's, and does not count.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const corpus = JSON.parse(
  fs.readFileSync(path.join(root, "docs", "reference", "data", "hero-affinities.json"), "utf8"),
);
const names = [...new Set(corpus.heroes.map((h) => h.name).filter((n) => n?.length >= 4))].sort();
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const out =
  process.env.PLACAST_NAMES_FILE ??
  path.join(os.homedir(), ".config", "placast", "champion-names.txt");
const lines = [
  "# Written by Rüstmeister's scripts/write-placast-names.mjs (npm run game:refresh). Do not edit.",
  ...names.map((n) => `(?-i:(?<![\\w/-])${escape(n)}(?![\\w-]))`),
];
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${lines.join("\n")}\n`);
console.log(`write-placast-names: ${names.length} names`);
