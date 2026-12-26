// The push's choice of Playwright specs (scripts/lib/affected-specs.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";

import { RUST, affectedSpecs, touchOf } from "../lib/affected-specs.mjs";

const FARM = "tests/playwright/farm.spec.ts";
const GEAR = "tests/playwright/gear.spec.ts";

/** Two specs; farm imports a helper; the bundle has a farm module whose
 *  lines 3 (farm ran it) and 9 (gear ran it) start functions, a constant
 *  module, a stylesheet main imports, and the catalog. */
const maps = {
  specs: [FARM, GEAR],
  testImporters: new Map([["tests/playwright/stage-picker.ts", [FARM]]]),
  bundle: new Set([
    "src/main.tsx",
    "src/farm/run.tsx",
    "src/farm/limits.ts",
    "src/App.css",
    "src/i18n/catalogs/en-US.ts",
  ]),
  importers: new Map([
    ["src/farm/limits.ts", ["src/farm/run.tsx"]],
    ["src/App.css", ["src/main.tsx"]],
  ]),
  coverage: {
    specs: [FARM, GEAR],
    files: {
      "src/farm/run.tsx": { b1: { 3: [0], 9: [1] } },
      "src/gone.ts": { b2: { 0: [1] } },
    },
    keys: { "farm.title": [0] },
  },
};

const M = (file) => ({ file, status: "M" });
/** A touch that answers `t` for every file. */
const touching = (t) => () => t;
const none = touching({ chains: [], keys: [] });

test("a changed line plays the specs that ran the innermost function holding it", () => {
  assert.deepEqual(
    affectedSpecs([M("src/farm/run.tsx")], maps, touching({ chains: [[3]], keys: [] })),
    { specs: [FARM] },
  );
  // a function no spec ran: the next one out that ran
  assert.deepEqual(
    affectedSpecs([M("src/farm/run.tsx")], maps, touching({ chains: [[5, 9]], keys: [] })),
    { specs: [GEAR] },
  );
  // nothing that ran holds it
  assert.deepEqual(
    affectedSpecs([M("src/farm/run.tsx")], maps, touching({ chains: [[6]], keys: [] })),
    { specs: [] },
  );
  // a function filed a line early by the source map
  assert.deepEqual(
    affectedSpecs([M("src/farm/run.tsx")], maps, touching({ chains: [[4]], keys: [] })),
    { specs: [FARM] },
  );
});

test("a change outside every function plays the whole suite", () => {
  assert.ok(
    "all" in
      affectedSpecs([M("src/farm/run.tsx")], maps, touching({ chains: [], keys: [], top: 1 })),
  );
});

test("a catalog entry plays the specs that read its key", () => {
  const t = touching({ chains: [], keys: ["farm.title", "farm.new"] });
  assert.deepEqual(affectedSpecs([M("src/i18n/catalogs/en-US.ts")], maps, t), { specs: [FARM] });
});

test("a module no spec ran counts by its direct importers, else the whole suite", () => {
  assert.deepEqual(affectedSpecs([M("src/farm/limits.ts")], maps, none), { specs: [FARM, GEAR] });
  assert.ok("all" in affectedSpecs([M("src/App.css")], maps, none));
});

test("specs and helpers by imports; a new file plays nothing; a gone one what ran it", () => {
  assert.deepEqual(affectedSpecs([M(GEAR)], maps, none), { specs: [GEAR] });
  assert.deepEqual(affectedSpecs([M("tests/playwright/stage-picker.ts")], maps, none), {
    specs: [FARM],
  });
  assert.deepEqual(affectedSpecs([{ file: "src/farm/new.tsx", status: "A" }], maps, none), {
    specs: [],
  });
  assert.deepEqual(affectedSpecs([{ file: "src/gone.ts", status: "D" }], maps, none), {
    specs: [GEAR],
  });
});

test("shared files, unknown files and a missing map play the whole suite", () => {
  for (const f of [
    "src/components.tsx",
    "src/theme.ts",
    "tests/playwright/tauri-mock.ts",
    "package-lock.json",
    "public/x.png",
  ]) {
    assert.ok("all" in affectedSpecs([M(f)], maps, none), f);
  }
  assert.ok(
    "all" in affectedSpecs([M("src/farm/run.tsx")], { ...maps, coverage: undefined }, none),
  );
});

test("docs, Rust and the tooling play nothing", () => {
  const changes = [
    "docs/testing.md",
    "crates/x/src/lib.rs",
    "scripts/check-full.mjs",
    "src/x.test.ts",
  ].map(M);
  assert.deepEqual(affectedSpecs(changes, maps, none), { specs: [] });
});

const OLD = `import { a } from "./a";
type T = number;
const LIMIT = 3;
export function f() {
  return [1].map((x) => x + LIMIT);
}
`;

test("touchOf: lines in functions give their chains, imports and types nothing, values the top", () => {
  const edit = (lineNo, text) => {
    const lines = OLD.split("\n");
    lines[lineNo - 1] = text;
    return touchOf("src/x.ts", OLD, lines.join("\n"), `@@ -${lineNo} +${lineNo} @@\n`);
  };
  assert.deepEqual(edit(5, "  return [1].map((x) => x - LIMIT);"), { chains: [[4, 3]], keys: [] });
  assert.deepEqual(edit(1, `import { a, b } from "./a";`), { chains: [], keys: [] });
  assert.deepEqual(edit(2, "type T = string;"), { chains: [], keys: [] });
  assert.deepEqual(edit(3, "const LIMIT = 4;"), { chains: [], keys: [], top: 3 });
  // a new function after f: nobody runs it until a caller changes
  const added = `${OLD}export function g() {\n  return 2;\n}\n`;
  assert.deepEqual(touchOf("src/x.ts", OLD, added, "@@ -6,0 +7,3 @@\n"), { chains: [], keys: [] });
});

test("touchOf: a catalog's changed entries give their keys", () => {
  const old = `const enUS = {\n  // a note\n  "farm.title": "Farm",\n  "farm.go":\n    "Go",\n} as const;\n`;
  const now = old.replace(`"Go"`, `"Start"`);
  assert.deepEqual(touchOf("src/i18n/catalogs/en-US.ts", old, now, "@@ -5 +5 @@\n"), {
    chains: [],
    keys: ["farm.go", "farm.go"],
  });
  assert.deepEqual(touchOf("src/i18n/catalogs/en-US.ts", old, old, "@@ -2 +2 @@\n"), {
    chains: [],
    keys: [],
  });
});

test("the Rust gates see Rust, its manifests, the shared manifests and its fixtures", () => {
  for (const f of [
    "crates/a/src/lib.rs",
    "Cargo.lock",
    "shared/game-surface.json",
    "tests/fixtures/a.json",
    "docs/reference/data/relics.json",
  ]) {
    assert.ok(RUST.test(f), f);
  }
  for (const f of ["src/farm/run.tsx", "docs/testing.md", "tests/playwright/farm.spec.ts"]) {
    assert.ok(!RUST.test(f), f);
  }
});

test("a spec the map never saw run plays with every change to the app, not to a spec", () => {
  const NEW = "tests/playwright/new.spec.ts";
  const more = { ...maps, specs: [FARM, GEAR, NEW] };
  const t = touching({ chains: [[3]], keys: [] });
  assert.deepEqual(affectedSpecs([M("src/farm/run.tsx")], more, t), { specs: [FARM, NEW] });
  assert.deepEqual(affectedSpecs([M(GEAR)], more, t), { specs: [GEAR] });
});
