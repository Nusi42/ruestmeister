// The app's own modules, loaded in node the way the app spells them — by a
// vite module runner (why vite and not node or tsx: run-unit-tests.mjs). One
// helper for every script that needs them: the unit tests and the arena
// replay.

import { realpathSync, rmSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";
import { ModuleRunner, ESModulesEvaluator } from "vite/module-runner";

export const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(
  /^\/([A-Za-z]:)/,
  "$1",
);

/** A runner over the app's module graph: `load("src/x.ts")` imports one;
 *  `close()` when done. `plugins`: vite plugins beside the config's own. */
export async function appModules(plugins = []) {
  // Spell the cwd the way node resolves it, for the reason scripts/vite-realpath.mjs
  // exists: vite's dep optimizer builds its output-lookup key from the LITERAL
  // `process.cwd()` while esbuild reports `metafile.outputs` relative to the
  // REALPATH, so a checkout reached through a junction makes the two disagree and
  // `esbuildOutputFromId` returns undefined — "Cannot read properties of undefined
  // (reading 'imports')". `optimizeDeps` below does not spare us: it stops the
  // crawl, not the optimizer pass. That script fixes the spelling by spawning
  // vite's bin with a resolved cwd; this runner IS the vite host, so it does the
  // same thing in-process. A no-op without a junction.
  try {
    process.chdir(realpathSync(process.cwd()));
  } catch {
    // Unreadable cwd is not this script's problem — let vite report it.
  }

  // `middlewareMode` so nothing listens on a port: we only want the module
  // graph, never an HTTP server. The app's own vite.config.ts still applies —
  // its manifest-stripping plugin is part of what a module under test sees.
  // A cache of its own: two of these at once (the gate runs its steps side by
  // side), or one beside the dev app, renamed the shared node_modules/.vite
  // under each other and died with EPERM.
  const cacheDir = `${ROOT}/node_modules/.cache/vite-node-${process.pid}`;
  const server = await createServer({
    root: ROOT,
    cacheDir,
    plugins,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    logLevel: "error",
    // The tests are Node-side scripts, not browser code: resolve the Node
    // condition so a dual-published dependency hands back its Node build.
    resolve: { conditions: ["node"] },
    // No dep CRAWLING. Pre-bundling exists to spare a BROWSER hundreds of
    // requests; here the scan only sends esbuild over the whole import graph,
    // where it reaches the browser-only corners of the app (@mui/icons-material,
    // by way of a type-only import in a module under test) and prints a scan
    // failure over an otherwise green run. A handful of Node-side imports needs
    // none of it.
    //
    // This does NOT switch the optimizer off, and reading it that way costs an
    // afternoon: `noDiscovery` stops the crawl, not the pass, and the project
    // config's own plugins still hand it deps to bundle (@vitejs/plugin-react
    // contributes react, react-dom and the jsx runtimes). The pass runs on every
    // cold node_modules/.vite — which is why only a release, whose `npm ci`
    // wipes node_modules, ever saw the junction bug the chdir above fixes.
    optimizeDeps: { noDiscovery: true, include: [] },
  });

  const runner = new ModuleRunner(
    {
      sourcemapInterceptor: "prepareStackTrace",
      // A one-shot run imports each file once and exits; the runner otherwise
      // defaults HMR on and refuses a transport that cannot hot-update.
      hmr: false,
      transport: {
        invoke: (payload) => server.environments.ssr.hot.handleInvoke(payload),
      },
    },
    new ESModulesEvaluator(),
  );

  return {
    load: (file) => runner.import(decodeURIComponent(pathToFileURL(`${ROOT}/${file}`).pathname)),
    close: async () => {
      await server.close();
      rmSync(cacheDir, { recursive: true, force: true });
    },
  };
}
