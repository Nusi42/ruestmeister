// Which Playwright specs a change can affect: what `npm run check:quick`
// plays with no spec named (docs/testing.md "What check:quick plays").
// `npm run check:full` and `npm run release:win` play all of them.
//
// Two maps place a change:
//
// - the IMPORTS of the specs, read from the source: a spec plays the helpers
//   and source files it imports, so a change to one plays every spec that
//   imports it;
// - the COVERAGE of the bundle: every spec boots the whole app, whose shell
//   imports nearly every module, so imports cannot tell which spec reaches
//   a line. Every Playwright run under `check-full.mjs` records, per spec,
//   the functions that ran (file and first line) and the catalog keys read
//   (tests/playwright/coverage.ts) into `node_modules/.cache/spec-map.json`.
//   A changed line plays the specs that ran the innermost function holding
//   it; a changed catalog entry, the specs that read its key.
//
// Whatever neither places runs the whole suite: a shared file (the shell,
// the theme, the components, the mock, the Playwright config, the build), a
// change outside every function (a constant, an object, a statement at the
// top of a module), a bundle file no spec ran whose direct importers no spec
// ran either, a file outside every known place, and every change while there
// is no coverage map yet. A change that cannot reach the bundle (docs, Rust,
// the hooks, the tooling) plays nothing; neither do an import line, a type, a
// new file (what calls it changed too) or code no spec ever ran.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import ts from "typescript";

/**
 * The cached coverage map:
 * `{ specs: [<spec>, …],
 *    files: { <file>: { <blob>: { <line>: [<spec index>, …] } } },
 *    keys: { <catalog key>: [<spec index>, …] } }`.
 * A function is filed under the line (from 0) it starts on in the file's
 * content `<blob>` (`git hash-object -w`) as it was when it ran.
 */
export const SPEC_MAP = "node_modules/.cache/spec-map.json";

/** Changes that play the whole suite, whatever the maps say. */
export const WHOLE = [
  /^src\/(App\.tsx|main\.tsx|components\.tsx|theme\.ts|state[^/]*)$/,
  /^tests\/playwright\/(fixtures|tauri-mock|timeouts|coverage)\.ts$/,
  /^(playwright\.config\.ts|vite\.config\.ts|index\.html|package(-lock)?\.json|tsconfig[^/]*\.json)$/,
  /^scripts\/(vite-realpath|strip-json-comments)\.mjs$/,
  /^shared\/embedded-manifests\.json$/,
];

/** Changes no spec can see, unless one of the maps places them first. */
export const NO_E2E = [
  /\.(md|rs|cs|csproj|ps1)$/,
  /\.test\.ts$/,
  /^(docs|userDocs|scripts|\.githooks|\.claude|\.vscode|dev|crates|src-tauri|gamebridge|clrhost-loader|SellfileCreator|plaCast|vendor|shared|tests\/fixtures)\//,
  /(^|\/)Cargo\.(toml|lock)$/,
  /^(rustfmt\.toml|Directory\.Build\.props|LICENSE|eslint\.config\.js|\.[a-z-]+(\.json)?)$/,
];

/** The changes Rust's clippy and tests have to see: Rust, its manifests,
 *  the shared manifests and the corpora compiled into the crates, and the
 *  fixtures its tests read. */
export const RUST =
  /\.rs$|(^|\/)Cargo\.(toml|lock)$|^(crates|src-tauri|shared|tests\/fixtures)\/|^docs\/reference\/data\/.*\.json$|^rustfmt\.toml$/;

/** The catalogs: their entries are placed by the keys the specs read. */
const CATALOG = /^src\/i18n\/catalogs\/[^/]+\.ts$/;
const TS_SOURCE = /\.tsx?$/;
const SOURCE = /\.(tsx?|jsx?|mjs|cjs)$/;
const IMPORT =
  /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']|import\.meta\.glob\(\s*["']([^"']+)["']|new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g;
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".mjs", ".json", "/index.ts", "/index.tsx"];

/** Repository-relative, forward slashes. */
const relative = (root, file) => path.relative(root, file).replace(/\\/g, "/");

/**
 * Runs git in `root` and answers what it printed.
 *
 * @param {string} root
 * @param {string[]} args
 * @param {{ env?: Record<string, string>, input?: string }} [options]
 */
const git = (root, args, { env, input } = {}) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    input,
    env: env && { ...process.env, ...env },
  });

/**
 * The files `file` imports, by relative path: imports, dynamic imports, the
 * files a `import.meta.glob` matches, workers' `new URL(…, import.meta.url)`.
 *
 * @param {string} file absolute
 * @returns {string[]} absolute
 */
function importsOf(file) {
  if (!SOURCE.test(file)) return [];
  const out = [];
  const dir = path.dirname(file);
  for (const m of fs.readFileSync(file, "utf8").matchAll(IMPORT)) {
    const spec = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]).split("?")[0];
    if (!spec.startsWith(".")) continue;
    if (m[4] !== undefined) {
      out.push(...fs.globSync(spec, { cwd: dir }).map((f) => path.resolve(dir, f)));
      continue;
    }
    const base = path.resolve(dir, spec);
    const hit = EXTENSIONS.map((e) => base + e).find(
      (f) => fs.existsSync(f) && fs.statSync(f).isFile(),
    );
    if (hit) out.push(hit);
  }
  return out;
}

/**
 * Every file reachable by imports from `entries`, each with its direct imports.
 *
 * @param {string} root
 * @param {string[]} entries repository-relative
 * @param {Map<string, string[]>} [known] imports already read, shared between calls
 * @param {(file: string) => boolean} [within] whose imports are followed;
 *   another file is a leaf
 * @returns {Map<string, string[]>} repository-relative
 */
export function importGraph(root, entries, known = new Map(), within = () => true) {
  const graph = new Map();
  const todo = [...entries];
  while (todo.length) {
    const key = todo.pop();
    if (graph.has(key)) continue;
    if (!within(key)) {
      graph.set(key, []);
      continue;
    }
    let deps = known.get(key);
    if (!deps) {
      deps = importsOf(path.join(root, key)).map((d) => relative(root, d));
      known.set(key, deps);
    }
    graph.set(key, deps);
    todo.push(...deps);
  }
  return graph;
}

/** @param {Map<string, string[]>} graph @returns {Map<string, string[]>} */
function reverse(graph) {
  const out = new Map();
  for (const [file, deps] of graph) {
    for (const d of deps) out.set(d, [...(out.get(d) ?? []), file]);
  }
  return out;
}

/**
 * The spec files of the suite, repository-relative.
 *
 * @param {string} root
 */
export function specFiles(root) {
  return fs
    .globSync("tests/playwright/**/*.spec.ts", { cwd: root })
    .map((f) => f.replace(/\\/g, "/"));
}

/**
 * The maps `affectedSpecs` reads, from the tree as it is.
 *
 * @param {string} root
 */
export function readMaps(root) {
  const specs = specFiles(root);
  const known = new Map();
  const bundle = importGraph(root, ["src/main.tsx"], known);
  const mapFile = path.join(root, SPEC_MAP);
  return {
    specs,
    /** file → the files that import it directly, among the specs' imports:
     *  the test files and what THEY import, not what that imports in turn
     *  (the mock imports a generated constant, which imports the app) */
    testImporters: reverse(importGraph(root, specs, known, (f) => f.startsWith("tests/"))),
    bundle: new Set(bundle.keys()),
    /** file → the files of the bundle that import it directly */
    importers: reverse(bundle),
    coverage: fs.existsSync(mapFile) ? JSON.parse(fs.readFileSync(mapFile, "utf8")) : undefined,
  };
}

/** The specs that import `file`, directly or through other files, or are it. */
function importingSpecs(file, specs, testImporters) {
  const seen = new Set();
  const todo = [file];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    todo.push(...(testImporters.get(f) ?? []));
  }
  return specs.filter((s) => seen.has(s));
}

/**
 * The specs the changes can affect, or why the whole suite runs.
 *
 * @param {{ file: string, status: string }[]} changes repository-relative;
 *   status `A` added, `D` deleted, anything else changed
 * @param {ReturnType<typeof readMaps>} maps
 * @param {(file: string, from: string | undefined) => Touch | undefined} touch
 *   what a change to `file` since the blob `from` (or the branch's base)
 *   touches; `undefined` when that version is gone
 * @returns {{ all: string } | { specs: string[] }}
 */
export function affectedSpecs(changes, maps, touch) {
  const { specs, testImporters, bundle, importers, coverage } = maps;
  const names = coverage?.specs ?? [];
  const picked = new Set();
  const add = (indices = []) => indices.forEach((i) => names[i] && picked.add(names[i]));
  /** every spec that ran any function of `file`, at any version */
  const ranFile = (file) =>
    Object.values(coverage?.files[file] ?? {}).flatMap((lines) => Object.values(lines).flat());

  let appChanged = false;
  for (const { file, status } of changes) {
    if (WHOLE.some((re) => re.test(file))) return { all: `${file} is shared by every spec` };
    importingSpecs(file, specs, testImporters).forEach((s) => picked.add(s));
    if (status === "A" || /^tests\/playwright\//.test(file)) continue;
    if (status === "D") {
      add(ranFile(file));
      continue;
    }
    if (!bundle.has(file)) {
      if (!NO_E2E.some((re) => re.test(file))) return { all: `${file} is in no map` };
      continue;
    }
    if (!coverage) return { all: `no coverage map yet (${SPEC_MAP})` };
    appChanged = true;
    if (CATALOG.test(file)) {
      const t = touch(file, undefined);
      if (!t || t.top) return { all: `${file}: a change outside its entries` };
      for (const key of t.keys) add(coverage.keys[key]);
      continue;
    }
    const groups = coverage.files[file];
    if (!groups || !TS_SOURCE.test(file)) {
      // Data, a stylesheet, a module no spec ran a function of: counted by
      // what imports it.
      const hit = ranFile(file).concat((importers.get(file) ?? []).flatMap(ranFile));
      if (!hit.length) return { all: `no spec ran ${file} or a file importing it` };
      add(hit);
      continue;
    }
    for (const [blob, lines] of Object.entries(groups)) {
      const t = touch(file, blob);
      if (!t) {
        add(Object.values(lines).flat());
        continue;
      }
      if (t.top) return { all: `${file}:${t.top}: a change outside every function` };
      for (const chain of t.chains) {
        // The innermost function holding the line that ran in any spec. The
        // source map may file a function a line early, on the call it is
        // passed to (`.then(` above `(x) =>`).
        const ran = chain.find((line) => lines[line] ?? lines[line - 1]);
        if (ran !== undefined) add(lines[ran] ?? lines[ran - 1]);
      }
    }
  }
  // A spec the map never saw run (its page is not the `page` fixture's, or
  // it is new) could run any of the app: it plays with every change to it.
  if (appChanged) specs.filter((s) => !names.includes(s)).forEach((s) => picked.add(s));
  return { specs: [...picked].sort() };
}

/**
 * What a change touches: for each changed line inside functions, the lines
 * (from 0) its enclosing functions start on, innermost first (`chains`); the
 * catalog keys whose entries changed (`keys`); or, when it reaches past
 * every function, the first such line (from 1, `top`).
 *
 * @typedef {{ chains: number[][], keys: string[], top?: number }} Touch
 */

const FUNCTION_KINDS = new Set([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.FunctionExpression,
  ts.SyntaxKind.ArrowFunction,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
  ts.SyntaxKind.Constructor,
]);

/** Top-level statements a change inside of changes nothing at run time. */
const INERT_KINDS = new Set([
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
]);

/**
 * One version of a source file, read for {@link touchOf}.
 *
 * @param {string} file the name (its extension picks TSX)
 * @param {string} text
 */
function parse(file, text) {
  const catalog = CATALOG.test(file);
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const line = (pos) => sf.getLineAndCharacterOfPosition(pos).line;
  /** @type {{ from: number, to: number }[]} */
  const fns = [];
  const visit = (node) => {
    if (FUNCTION_KINDS.has(node.kind)) {
      fns.push({ from: line(node.getStart(sf)), to: line(node.getEnd()) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  // Innermost first: the shortest span holding a line is found first.
  fns.sort((a, b) => a.to - a.from - (b.to - b.from));
  const statements = sf.statements.map((s) => ({
    node: s,
    from: line(s.getStart(sf)),
    to: line(s.getEnd()),
  }));
  return {
    /** the start lines of the functions holding line `at`, innermost first */
    chain: (at) => fns.filter((f) => f.from <= at && at <= f.to).map((f) => f.from),
    /** what line `at`, outside every function, holds: nothing, a key, or a value */
    outside(at) {
      const st = statements.find((s) => s.from <= at && at <= s.to);
      if (!st || INERT_KINDS.has(st.node.kind)) return { inert: true };
      if (catalog && ts.isVariableStatement(st.node)) {
        let init = st.node.declarationList.declarations[0]?.initializer;
        // `{ … } as const`, `{ … } satisfies T`
        while (init && (ts.isAsExpression(init) || ts.isSatisfiesExpression(init))) {
          init = init.expression;
        }
        if (init && ts.isObjectLiteralExpression(init) && line(init.getStart(sf)) < at) {
          const prop = init.properties.find(
            (p) => line(p.getStart(sf)) <= at && at <= line(p.getEnd()),
          );
          if (!prop) return at < line(init.getEnd()) ? { inert: true } : { value: true };
          if (prop.name && (ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name))) {
            return { key: prop.name.text };
          }
        }
      }
      return { value: true };
    },
  };
}

/**
 * What the change of `file` from `oldText` to `newText` touches, from git's
 * line diff (`-U0` hunks `@@ -a,b +c,d @@`).
 *
 * @param {string} file
 * @param {string} oldText
 * @param {string} newText
 * @param {string} diff
 * @returns {Touch}
 */
export function touchOf(file, oldText, newText, diff) {
  const before = parse(file, oldText);
  const after = parse(file, newText);
  /** @type {Touch} */
  const touch = { chains: [], keys: [] };
  /** Line `at` (from 0) of one version, outside every function there. */
  const outside = (version, at) => {
    const o = version.outside(at);
    if (o.key !== undefined) touch.keys.push(o.key);
    else if (o.value && touch.top === undefined) touch.top = at + 1;
  };
  for (const m of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const [a, b, c, d] = [m[1], m[2] ?? "1", m[3], m[4] ?? "1"].map(Number);
    if (b === 0) {
      // Inserted after old line a: inside the functions holding both
      // neighbours, or between statements.
      const below = new Set(before.chain(a));
      const chain = before.chain(a - 1).filter((f) => below.has(f));
      if (chain.length) touch.chains.push(chain);
    }
    for (let at = a - 1; at < a - 1 + b; at++) {
      const chain = before.chain(at);
      if (chain.length) touch.chains.push(chain);
      else outside(before, at);
    }
    // The new lines: a function nobody ran yet changes nothing until what
    // calls it does; anything else outside a function is a value.
    for (let at = c - 1; at < c - 1 + d; at++) {
      if (!after.chain(at).length) outside(after, at);
    }
  }
  return touch;
}

/**
 * {@link touchOf} with the versions from git: the blob `from` (or, without
 * one, the file at `base`) against the file in the tree. `undefined` when
 * that version is gone (git prunes a blob nothing refers to).
 *
 * @param {string} root
 * @param {string} base
 * @returns {(file: string, from: string | undefined) => Touch | undefined}
 */
export function gitTouch(root, base) {
  const run = (...args) => git(root, args);
  const cache = new Map();
  return (file, from) => {
    const id = `${file}\0${from}`;
    if (!cache.has(id)) {
      let touch;
      try {
        const old = from ?? run("rev-parse", `${base}:${file}`).trim();
        const now = run("hash-object", "-w", "--", file).trim();
        touch = touchOf(
          file,
          run("cat-file", "blob", old),
          fs.readFileSync(path.join(root, file), "utf8"),
          run("diff", "-U0", old, now),
        );
      } catch {
        touch = undefined;
      }
      cache.set(id, touch);
    }
    return cache.get(id);
  };
}

/**
 * The working tree as a commit would hold it now, new files included: a
 * tree id, written through a copy of the index (the real one is untouched).
 *
 * @param {string} root
 * @returns {string}
 */
export function worktreeTree(root) {
  const index = path.join(root, "node_modules/.cache/push-index");
  const env = { GIT_INDEX_FILE: index };
  fs.mkdirSync(path.dirname(index), { recursive: true });
  fs.copyFileSync(
    path.resolve(root, git(root, ["rev-parse", "--git-path", "index"]).trim()),
    index,
  );
  git(root, ["add", "-A"], { env });
  return git(root, ["write-tree"], { env }).trim();
}

/**
 * What changed for check:quick to look at: the tree as it is now against the
 * last tree a check passed on here (`since`, the map's `tree`), or, without
 * one, against where the branch left the master's `main` (`origin/main`).
 * `undefined` when there is neither.
 *
 * @param {string} root
 * @param {string} [since] a tree id
 * @returns {{ base: string, tree: string,
 *   changes: { file: string, status: string }[] } | undefined}
 */
export function branchChanges(root, since) {
  const run = (...args) => git(root, args);
  const exists = (rev) => {
    try {
      run("cat-file", "-e", rev);
      return true;
    } catch {
      return false;
    }
  };
  let base = since && exists(`${since}^{tree}`) ? since : undefined;
  try {
    base ??= run("merge-base", "HEAD", "origin/main").trim();
  } catch {
    return undefined;
  }
  const tree = worktreeTree(root);
  const fields = run("diff-tree", "-r", "--name-status", "--no-renames", "-z", base, tree).split(
    "\0",
  );
  const changes = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    changes.push({ status: fields[i], file: fields[i + 1] });
  }
  return { base, tree, changes };
}

/**
 * Folds the lines a run's tests wrote (tests/playwright/coverage.ts) into the
 * cached map, after a run that passed (a failed one leaves the map alone, so
 * the next check:quick still sees its change as one). The whole suite REPLACES the
 * map; any other run (some specs, a `--grep`) only ADDS to the specs it
 * played, since it may have seen less than a spec runs. A spec
 * that ran a file anew leaves that file's older versions, whose lines no
 * longer match.
 *
 * @param {string} root
 * @param {string} dir the folder the run wrote into
 * @param {boolean} replace the run was the whole suite
 * @param {string} [tree] the tree the run checked ({@link worktreeTree}),
 *   when it was check:quick's pick or a full check: the next check:quick
 *   looks at what changed since
 */
export function foldCoverage(root, dir, replace, tree) {
  /** @type {Map<string, { files: Map<string, Set<number>>, keys: Set<string> }>} */
  const ran = new Map();
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    for (const line of fs.readFileSync(path.join(dir, name), "utf8").split("\n")) {
      if (!line.trim()) continue;
      const { spec, files, keys } = JSON.parse(line);
      const seen = ran.get(spec) ?? { files: new Map(), keys: new Set() };
      for (const [file, lines] of Object.entries(files)) {
        const set = seen.files.get(file) ?? new Set();
        lines.forEach((l) => set.add(l));
        seen.files.set(file, set);
      }
      keys.forEach((k) => seen.keys.add(k));
      ran.set(spec, seen);
    }
  }
  const mapFile = path.join(root, SPEC_MAP);
  const map =
    !replace && fs.existsSync(mapFile)
      ? JSON.parse(fs.readFileSync(mapFile, "utf8"))
      : { specs: [], files: {}, keys: {} };
  const files = [...new Set([...ran.values()].flatMap((r) => [...r.files.keys()]))].filter((f) =>
    fs.existsSync(path.join(root, f)),
  );
  const blobs = git(root, ["hash-object", "-w", "--stdin-paths"], { input: files.join("\n") })
    .split(/\r?\n/)
    .filter(Boolean);
  const blobOf = new Map(files.map((f, i) => [f, blobs[i]]));
  const push = (list, i) => {
    if (!list.includes(i)) list.push(i);
    return list;
  };
  for (const [spec, seen] of ran) {
    let i = map.specs.indexOf(spec);
    if (i < 0) i = map.specs.push(spec) - 1;
    for (const [file, lines] of seen.files) {
      const blob = blobOf.get(file);
      if (!blob) continue;
      const groups = (map.files[file] ??= {});
      for (const [other, byLine] of Object.entries(groups)) {
        if (other === blob) continue;
        for (const [l, list] of Object.entries(byLine)) {
          byLine[l] = list.filter((x) => x !== i);
          if (!byLine[l].length) delete byLine[l];
        }
        if (!Object.keys(byLine).length) delete groups[other];
      }
      const byLine = (groups[blob] ??= {});
      for (const l of lines) byLine[l] = push(byLine[l] ?? [], i);
    }
    for (const key of seen.keys) map.keys[key] = push(map.keys[key] ?? [], i);
  }
  if (tree) map.tree = tree;
  fs.mkdirSync(path.dirname(mapFile), { recursive: true });
  fs.writeFileSync(mapFile, JSON.stringify(map));
}
