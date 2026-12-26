// The LOCAL PACK: what a build picks up beside the public sources. Today that
// is the game's pictures, which are not in this repository: anybody makes them
// from their own installed game with `npm run art:sync`.
//
//   <pack>/art/<kind>/<name>.webp       one folder per kind (KINDS)
//   <pack>/art/slots/slot-glyphs.json   the game's gear slot symbols, if any
//   <pack>/release-check.mjs            run by release:win before it builds, with
//                                       the checkout as its argument
//
// WHERE IT IS, first match wins:
//   1. RUESTMEISTER_LOCAL_PACK; set but empty means "build without a pack";
//   2. ~/.config/ruestmeister/local-pack-dir.txt, for every checkout on the
//      machine;
//   3. local-pack/ in this checkout (gitignored), where art:sync puts it.
// The variable and the file may name several folders (`;` between them, one a
// line): the pictures come from the first, the release checks from each.
//
// Without one the app builds and runs: a picture then comes out of the
// installed game (src-tauri/src/pictures.rs), or a plain symbol stands in.
//
// THE TESTS WITHOUT A PACK play a build of placeholders: every picture's NAME
// (tests/fixtures/art-names.json, which art:sync keeps), and a drawn box for
// each, so a spec finds the picture it looks for on any machine
// (RUESTMEISTER_LOCAL_PACK=placeholder; the Playwright config sets it).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PACK_ENV = "RUESTMEISTER_LOCAL_PACK";
export const PACK_FILE = join(homedir(), ".config", "ruestmeister", "local-pack-dir.txt");
const PACK_IN_CHECKOUT = join(ROOT, "local-pack");
export const PLACEHOLDER = "placeholder";
export const NAMES_FILE = join(ROOT, "tests", "fixtures", "art-names.json");

/** The kinds of pictures, each its own folder. */
export const KINDS = [
  "blessings",
  "blessings-small",
  "champs",
  "effects",
  "elements",
  "gear",
  "gemstones",
  "items",
  "markers",
  "masteries",
  "relics",
  "resources",
  "sets",
  "shards",
  "skills",
];

/** The pack folders, the pictures' first; none without a pack. A named one
 *  that is not there is an error: a build without pictures must never happen
 *  by a typo. */
export function localPackDirs(env = process.env, file = PACK_FILE, own = PACK_IN_CHECKOUT) {
  const named = (dir, by) => {
    if (existsSync(dir)) return resolve(dir);
    throw new Error(`local pack: ${by} names ${dir}, which is not there`);
  };
  if (env[PACK_ENV] !== undefined) {
    return env[PACK_ENV].split(";")
      .map((d) => d.trim())
      .filter((d) => d && d !== PLACEHOLDER)
      .map((d) => named(d, PACK_ENV));
  }
  if (existsSync(file)) {
    const lines = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    if (lines.length) return lines.map((l) => named(l, file));
  }
  return existsSync(own) ? [own] : [];
}

/** The folder the pictures come from, or null. */
export const localPackDir = (...from) => localPackDirs(...from)[0] ?? null;

/** The pack's pictures folder: what a script reads and writes. A machine
 *  without a pack gets one in the checkout. */
export function packArtDir() {
  return join(localPackDir() ?? PACK_IN_CHECKOUT, "art");
}

const ID = "virtual:local-pack";
const RESOLVED = `\0${ID}`;
/** The module's source: every picture as an import, so vite ships it as a file
 *  of its own like any asset. */
function moduleOf(pack) {
  const imports = [];
  const kinds = KINDS.map((kind) => {
    const dir = pack && join(pack, "art", kind);
    const files = dir && existsSync(dir) ? readdirSync(dir).sort() : [];
    const entries = files
      .filter((f) => f.endsWith(".webp"))
      .map((f) => {
        const local = `i${imports.length}`;
        const path = `${join(dir, f).replaceAll("\\", "/")}?url`;
        imports.push(`import ${local} from ${JSON.stringify(path)};`);
        return `${JSON.stringify(f.slice(0, -".webp".length))}:${local}`;
      });
    return `${JSON.stringify(kind)}:{${entries.join(",")}}`;
  });
  const glyphs = pack && join(pack, "art", "slots", "slot-glyphs.json");
  return [
    ...imports,
    `export const art = {${kinds.join(",")}};`,
    `export const slotGlyphs = ${glyphs && existsSync(glyphs) ? readFileSync(glyphs, "utf8") : "null"};`,
  ].join("\n");
}

/** Every build this process starts from here plays the tests: with the
 *  machine's pack, else with placeholders. An explicit variable stays. */
export function testPack() {
  if (process.env[PACK_ENV] === undefined && localPackDir() == null)
    process.env[PACK_ENV] = PLACEHOLDER;
}

/** Each kind's picture names in a pack. */
export function namesIn(pack) {
  const list = (kind) => {
    const dir = join(pack, "art", kind);
    const files = existsSync(dir) ? readdirSync(dir) : [];
    return files.filter((f) => f.endsWith(".webp")).map((f) => f.slice(0, -".webp".length));
  };
  return Object.fromEntries(KINDS.map((kind) => [kind, list(kind).sort()]));
}

/** `namesIn` as tests/fixtures/art-names.json holds it, one kind a line. */
export const namesText = (names) =>
  `{\n${Object.entries(names)
    .map(([kind, list]) => `  ${JSON.stringify(kind)}: ${JSON.stringify(list)}`)
    .join(",\n")}\n}\n`;

/** The placeholder pack: a box of the kind's own shape, its name in the URL. */
function placeholderModule() {
  return [
    `import names from ${JSON.stringify(NAMES_FILE.replaceAll("\\", "/"))};`,
    `const size = (kind) => (kind === "champs" ? [140, 182] : [120, 120]);`,
    `const box = (kind, name) => {`,
    `  const [w, h] = size(kind);`,
    `  const attrs = "width='" + w + "' height='" + h + "'";`,
    `  const svg = "<svg xmlns='http://www.w3.org/2000/svg' " + attrs + "><title>" + kind + "/" + name + "</title><rect " + attrs + " fill='#456'/></svg>";`,
    `  return "data:image/svg+xml," + encodeURIComponent(svg);`,
    `};`,
    `export const art = Object.fromEntries(Object.entries(names).map(([kind, list]) => [kind, Object.fromEntries(list.map((n) => [n, box(kind, n)]))]));`,
    `export const slotGlyphs = null;`,
  ].join("\n");
}

/** The vite plugin behind `virtual:local-pack` (src/localPack.d.ts). */
export function localPackPlugin() {
  const pack = localPackDir();
  const placeholder = !!process.env[PACK_ENV]?.split(";").some((d) => d.trim() === PLACEHOLDER);
  return {
    name: "local-pack",
    enforce: "pre",
    config: () => (pack ? { server: { fs: { allow: [ROOT, pack] } } } : {}),
    buildStart() {
      this.info?.(
        pack ? `local pack: ${pack}` : "no local pack: built without the game's pictures",
      );
    },
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      return placeholder ? placeholderModule() : moduleOf(pack);
    },
  };
}
