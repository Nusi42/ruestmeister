/**
 * Which source files a spec runs: the coverage map behind check:quick's
 * choice of specs (`scripts/lib/affected-specs.mjs`, docs/testing.md "What
 * check:quick plays").
 *
 * Off unless `RUESTMEISTER_SPEC_MAP_DIR` names a folder, which every Playwright
 * run of `check-full.mjs` sets. Then each test's page records which
 * functions of the bundle ran (V8's binary coverage: ran or not, no
 * counts), the bundle's source map (built with `RUESTMEISTER_SOURCEMAP`,
 * `vite.config.ts`) turns each into the file and line it starts on, and
 * `translate` (src/i18n/index.tsx) notes each catalog key read. One line per
 * test, `{ spec, files: { <file>: [<line>, …] }, keys }`, goes into a file of
 * that folder; `check-full.mjs` folds the lines into the map once the suite
 * is done.
 *
 * What it cannot see: a module's top-level code (it runs in every test),
 * code that runs in a web worker, and what a page did before it reloaded.
 * The map is a guide to what a change can break, not a proof; the full run
 * (`check:full`, release:win) is.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";

const DIR = process.env.RUESTMEISTER_SPEC_MAP_DIR;
/** The page global `translate` adds each key it reads to (src/i18n/index.tsx). */
const KEYS_GLOBAL = "__ruestmeisterKeys";

type Script = { lineStarts: number[]; map: SourceMap; dir: string };

/** Each bundle script once per worker, by URL; `null` for one without a map. */
const scripts = new Map<string, Script | null>();

function script(root: string, url: string): Script | null {
  const known = scripts.get(url);
  if (known !== undefined) return known;
  let found: Script | null = null;
  const file = path.join(root, "dist", decodeURIComponent(new URL(url).pathname));
  if (existsSync(`${file}.map`)) {
    const text = readFileSync(file, "utf8");
    const lineStarts = [0];
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) lineStarts.push(i + 1);
    const map = new SourceMap(JSON.parse(readFileSync(`${file}.map`, "utf8")));
    found = { lineStarts, map, dir: path.dirname(file) };
  }
  scripts.set(url, found);
  return found;
}

/** The repository file and line (from 0) the bundle's character `offset`
 *  came from. */
function sourceAt(root: string, s: Script, offset: number): [string, number] | undefined {
  let lo = 0;
  let hi = s.lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s.lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  const entry = s.map.findEntry(lo, offset - s.lineStarts[lo]);
  if (!("originalSource" in entry) || !entry.originalSource) return undefined;
  const file = path.relative(root, path.resolve(s.dir, entry.originalSource));
  return [file.replace(/\\/g, "/"), entry.originalLine];
}

/**
 * Starts recording `page`; the function it returns writes what the test ran.
 * `undefined` when the map is off. Never fails a test: a page that closed or
 * a session that broke records nothing.
 */
export async function coverPage(
  page: Page,
): Promise<((testInfo: TestInfo) => Promise<void>) | undefined> {
  if (!DIR) return undefined;
  // The catalog keys the page reads (`translate`, src/i18n/index.tsx).
  await page.addInitScript((name) => {
    (globalThis as Record<string, unknown>)[name] = new Set<string>();
  }, KEYS_GLOBAL);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.startPreciseCoverage", { callCount: false, detailed: false });
  return async (testInfo) => {
    try {
      if (page.isClosed()) return;
      const root = path.dirname(testInfo.config.configFile ?? "");
      const { result } = await cdp.send("Profiler.takePreciseCoverage");
      /** file → the lines (from 0) where a function that ran starts */
      const files: Record<string, Set<number>> = {};
      for (const entry of result) {
        if (!entry.url.startsWith("http")) continue;
        const s = script(root, entry.url);
        if (!s) continue;
        for (const fn of entry.functions) {
          const range = fn.ranges[0];
          // Offset 0 is the script's own top level: it runs in every test.
          if (!range.count || range.startOffset === 0) continue;
          const at = sourceAt(root, s, range.startOffset);
          if (!at || at[0].startsWith("node_modules/")) continue;
          (files[at[0]] ??= new Set()).add(at[1]);
        }
      }
      const spec = path.relative(root, testInfo.file).replace(/\\/g, "/");
      const keys = await page.evaluate(
        (name) => [
          ...(((globalThis as Record<string, unknown>)[name] as Set<string> | undefined) ?? []),
        ],
        KEYS_GLOBAL,
      );
      const lines = Object.fromEntries(Object.entries(files).map(([f, set]) => [f, [...set]]));
      const line = JSON.stringify({ spec, files: lines, keys });
      appendFileSync(path.join(DIR, `${process.pid}.jsonl`), `${line}\n`);
    } catch {
      // A page torn down under the session: this test adds nothing.
    }
  };
}
