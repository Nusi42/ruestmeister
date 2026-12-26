// The notes carry no session data (scripts/lib/notes.mjs) and the private
// pattern list's parsing (scripts/lib/private-patterns.mjs).
// Run: npm run test:scripts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { cleanNote } from "../lib/after-edit.mjs";
import {
  NOTE_FILES,
  SESSION_KEY,
  hasToolKeys,
  sessionLines,
  withoutToolKeys,
} from "../lib/notes.mjs";
import {
  findPrivate,
  loadPatterns,
  parsePatterns,
  patternsLabel,
  patternsPaths,
  PATTERNS_ENV,
} from "../lib/private-patterns.mjs";

const NOTE = [
  "---",
  "name: a",
  `${SESSION_KEY}: 123`,
  "modified: 2026-01-01",
  "metadata:",
  "  node_type: memory",
  `  ${SESSION_KEY}: 456`,
  "---",
  "modified: stays in the body",
  "",
].join("\n");

test("the tool keys are removed from the front matter only", () => {
  assert.equal(hasToolKeys(NOTE), true);
  assert.equal(
    withoutToolKeys(NOTE),
    "---\nname: a\nmetadata:\n---\nmodified: stays in the body\n",
  );
  assert.equal(hasToolKeys(withoutToolKeys(NOTE)), false);
  assert.equal(
    withoutToolKeys("# no front matter\nmodified: x\n"),
    "# no front matter\nmodified: x\n",
  );
});

test("a session line is found anywhere in a note; the bare word is not one", () => {
  assert.deepEqual(sessionLines(NOTE), [3, 7]);
  assert.deepEqual(sessionLines("Claude Code writes originSessionId into notes.\n"), []);
});

test("only the notes are cleaned", () => {
  assert.deepEqual(NOTE_FILES, ["docs/BACKLOG.md", "MEMORY.md"]);
  assert.equal(cleanNote("unused", "docs/other.md"), false);
});

test("a pattern file holds one case-blind expression per line, comments skipped", () => {
  const patterns = parsePatterns("# names\n\n\\bsam\\b\r\nexample\\.org\n", "common/p.txt");
  assert.deepEqual(
    patterns.map((p) => p.line),
    [3, 4],
  );
  assert.deepEqual(findPrivate("Hi SAM, see example.org", patterns, "f.md"), [
    "f.md:1:4: private pattern common/p.txt:3",
    "f.md:1:13: private pattern common/p.txt:4",
  ]);
  // A whole-word pattern leaves the value inside other words alone.
  assert.deepEqual(findPrivate("samples", patterns, "f.md"), []);
  // A broken line is named by file and line, never echoed.
  assert.throws(() => parsePatterns("ok\n(sam\n", "repo/p.txt"), /repo\/p\.txt:2 is not/);
});

test("the pattern files are the shared one and the repository's, unless the environment lists others", () => {
  const [common, own] = patternsPaths({});
  assert.match(common, /[\\/]\.config[\\/]common[\\/]private-patterns\.txt$/);
  assert.match(own, /[\\/]\.config[\\/]ruestmeister[\\/]private-patterns\.txt$/);
  assert.deepEqual(patternsPaths({ [PATTERNS_ENV]: `a.txt${path.delimiter}b.txt` }), [
    "a.txt",
    "b.txt",
  ]);
  assert.equal(
    patternsLabel(path.join("x", "common", "private-patterns.txt")),
    "common/private-patterns.txt",
  );
});

test("both pattern files are read, a missing one skipped, findings name the file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "patterns-"));
  fs.mkdirSync(path.join(dir, "common"));
  fs.mkdirSync(path.join(dir, "repo"));
  const common = path.join(dir, "common", "private-patterns.txt");
  const own = path.join(dir, "repo", "private-patterns.txt");
  fs.writeFileSync(common, "\\bsam\\b\n");
  fs.writeFileSync(own, "# own\nexample\\.org\n");
  const missing = path.join(dir, "none", "private-patterns.txt");
  const env = { [PATTERNS_ENV]: [common, missing, own].join(path.delimiter) };
  assert.deepEqual(findPrivate("sam at example.org", loadPatterns(env) ?? [], "f"), [
    "f:1:1: private pattern common/private-patterns.txt:1",
    "f:1:8: private pattern repo/private-patterns.txt:2",
  ]);
  assert.equal(loadPatterns({ [PATTERNS_ENV]: missing }), undefined, "no file at all");
  fs.rmSync(dir, { recursive: true });
});
