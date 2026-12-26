#!/usr/bin/env node
// The app icon's files, from its two drawings (scripts/gen-banner.mjs):
// icon-small.svg for 48 px and less, icon.svg above. Run after either changed.
//
//   npm run gen:icons
//
// `tauri icon` draws each whole set into a scratch folder; this takes every
// file and every size inside icon.ico from the drawing it belongs to. The page's
// favicon (public/app-icon.png) is the 32 px file. icon.icns is icon.svg's.

import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { mergeIco, pngWidth } from "./lib/ico.mjs";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ICONS = join(ROOT, "src-tauri", "icons");
const SMALL = 48;

const scratch = mkdtempSync(join(tmpdir(), "ruestmeister-icons-"));
/** `tauri icon`'s set from one drawing. */
function drawn(name) {
  const out = join(scratch, name);
  const cli = join(ROOT, "node_modules", "@tauri-apps", "cli", "tauri.js");
  const args = [cli, "icon", join(ICONS, `${name}.svg`), "--output", out];
  const run = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`tauri icon ${name}: ${run.stderr || run.stdout}`);
  return out;
}

try {
  const [large, small] = [drawn("icon"), drawn("icon-small")];
  // android/ and ios/ are folders: not ours.
  const files = readdirSync(large, { withFileTypes: true }).filter((f) => f.isFile());
  for (const { name } of files) {
    const to = join(ICONS, name);
    if (name.endsWith(".ico")) {
      const merged = mergeIco(
        readFileSync(join(small, name)),
        readFileSync(join(large, name)),
        SMALL,
      );
      writeFileSync(to, merged);
    } else {
      const isSmall = name.endsWith(".png") && pngWidth(readFileSync(join(large, name))) <= SMALL;
      copyFileSync(join(isSmall ? small : large, name), to);
    }
  }
  copyFileSync(join(ICONS, "32x32.png"), join(ROOT, "public", "app-icon.png"));
  console.log(`gen:icons: wrote ${files.length} files and public/app-icon.png`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
