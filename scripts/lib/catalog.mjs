// Reads a translation catalog (src/i18n/catalogs/*.ts) the ONE way every
// check script reads it: the catalog is a flat object literal of
// `"key": "value"` — the value may wrap onto the next line, and may be
// single-quoted when it holds a double quote. Doc comments (`/** … */`) and
// `//` lines sit between entries.

import { readFileSync } from "node:fs";

const ENTRY = /^\s*"([^"]+)":\s*\n?\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/gm;

/** Every entry of `file`, in order: its key, its unescaped value and its
 *  1-based line. `text` lets a caller that already read the file pass it. */
export function catalogEntries(file, text = readFileSync(file, "utf8")) {
  const out = [];
  for (const m of text.matchAll(ENTRY)) {
    out.push({
      key: m[1],
      value: m[2].slice(1, -1).replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c)),
      line: text.slice(0, m.index).split("\n").length,
    });
  }
  return out;
}
