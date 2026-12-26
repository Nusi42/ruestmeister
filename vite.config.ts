import { readFileSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Socket } from "node:net";
import { defineConfig, type Plugin } from "vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import { localPackPlugin } from "./scripts/lib/local-pack.mjs";
import { stripAnnotations, embeddedManifests } from "./scripts/strip-json-comments.mjs";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

/**
 * Keeps the manifests' prose out of the bundle.
 *
 * The JSON manifests the UI imports document themselves at length — including
 * notes from live probing — for whoever maintains them after a game update. The
 * UI reads only the data, so annotation keys (`_foo`, never `__foo`) are dropped
 * here, in dev and build alike, exactly as `gamelink/build.rs` and
 * `src-tauri/build.rs` do for Rust and the plugin's pre-build step does for C#.
 *
 * Which files: `shared/embedded-manifests.json`, the one list all four
 * toolchains read.
 */
function stripManifestAnnotations(): Plugin {
  const paths = embeddedManifests().map((m: { path: string }) => m.path);
  return {
    name: "strip-manifest-annotations",
    enforce: "pre",
    // Returns JSON *text*, not a module: vite's own json plugin still runs
    // after this one and parses whatever load() produced. Returning the file's
    // real id also keeps it in the module graph, so `npm run dev` still
    // hot-reloads when a manifest is edited.
    load(id) {
      const normalized = id.replace(/\\/g, "/").split("?")[0];
      if (!paths.some((p) => normalized.endsWith(p))) return null;
      return JSON.stringify(stripAnnotations(JSON.parse(readFileSync(normalized, "utf8"))));
    },
  };
}

/**
 * `vite preview` as the e2e suite needs it.
 *
 * Files go out as they are. Vite compresses every answer afresh, in one
 * process: with 16 Playwright workers each test waited ~0.7 s for the bundle
 * instead of ~0.1 s. Only the e2e suite uses preview, over loopback, where
 * compressing saves nothing.
 *
 * And a connection the browser closes is reset. Closed the usual way Windows
 * keeps its port taken for a while (TIME_WAIT), about seven per test: full runs
 * died now and then on ERR_ADDRESS_IN_USE or ERR_NO_BUFFER_SPACE.
 *
 * And the bundle's assets are answered from memory, each file read once.
 * Vite's static server pipes a file stream into the answer, and an answer
 * reset as above leaves that stream, and its file handle, open: late in a
 * full run (~1,800 tests, thousands of images each) the server died on
 * EMFILE and every test after it failed. A whole read closes its handle;
 * the names carry a content hash, so a file read once never changes.
 *
 * And it says when it stood still or answered late: now and then every worker
 * waits ~10 s at one moment (docs/BACKLOG.md, "every worker stalls"), and the
 * run's log then tells whether the server was why.
 */
/** What the bundle's assets folder holds, by extension. Anything else goes to vite. */
const ASSET_TYPES: Record<string, string> = {
  js: "text/javascript",
  css: "text/css",
  webp: "image/webp",
  png: "image/png",
  svg: "image/svg+xml",
  wasm: "application/wasm",
  json: "application/json",
};

/** How often the preview server looks whether it stood still, and from when
 *  it says so. */
const BEAT_MS = 250;
const LATE_MS = 1_000;

function previewForTests(): Plugin {
  return {
    name: "preview-for-tests",
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        delete req.headers["accept-encoding"];
        next();
      });
      const late = (what: string, ms: number) => {
        if (ms > LATE_MS)
          console.log(`[preview] ${new Date().toISOString()} ${what}: ${Math.round(ms)} ms`);
      };
      let beat = performance.now();
      setInterval(() => {
        const now = performance.now();
        late("stood still", now - beat - BEAT_MS);
        beat = now;
      }, BEAT_MS).unref();
      server.middlewares.use((req, res, next) => {
        const from = performance.now();
        res.once("close", () => late(`${req.method} ${req.url}`, performance.now() - from));
        next();
      });
      const assets = resolve(server.config.root, server.config.build.outDir, "assets");
      const kept = new Map<string, Promise<Buffer>>();
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        const name = path.startsWith("/assets/") ? path.slice("/assets/".length) : "";
        const type = ASSET_TYPES[name.slice(name.lastIndexOf(".") + 1)];
        if (
          (req.method !== "GET" && req.method !== "HEAD") ||
          !type ||
          name.includes("/") ||
          name.includes("..")
        ) {
          next();
          return;
        }
        const body = kept.get(name) ?? readFile(resolve(assets, name));
        kept.set(name, body);
        body.then(
          (bytes) => {
            res.setHeader("Content-Type", type);
            res.setHeader("Content-Length", bytes.length);
            res.end(req.method === "HEAD" ? undefined : bytes);
          },
          () => {
            kept.delete(name);
            next();
          },
        );
      });
      server.httpServer.on("connection", (socket: Socket) => {
        // First in line: node's own handler would answer with a plain close.
        socket.prependListener("end", () => socket.resetAndDestroy());
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(async ({ command }) => ({
  // The checkout as the DISK spells it. A shell started at `c:\…` (VS Code's
  // terminal does that) hands vite a lower-case drive letter while rollup
  // resolves index.html to `C:\…`, and the build dies on index.html's inline
  // <style>: "No matching HTML proxy module found".
  // @ts-expect-error process is a nodejs global
  root: realpathSync.native(process.cwd()),
  // THE REACT COMPILER: components are memoized on
  // their inputs, so a re-render recomputes only what changed. The code was
  // written and linted for it (react-hooks v7's compiler rules) but it was
  // never switched on: the Routine page recomputed everything on every
  // re-render, ~200 ms each, about once a second. A component the compiler
  // cannot handle (a syntax it does not support yet, a disabled hooks rule)
  // is left as it is, uncompiled.
  plugins: [
    stripManifestAnnotations(),
    localPackPlugin(),
    previewForTests(),
    react(),
    // Explicit `compact` silences Babel's ">500KB, deoptimised styling" note
    // for the i18n catalogs: the build compacts everything (it is minified
    // anyway), dev keeps the transformed code readable.
    babel({ presets: [reactCompilerPreset()], compact: command === "build" }),
  ],

  build: {
    // Art ships as FILES, never inlined into the JS bundle. Vite's default
    // inlines anything under 4 kB as a base64 data URI, which quietly swallowed
    // the champion portraits the SFC fill contributes (WebP, ~2 kB each) — 225
    // images became bundle bytes that parse on every start and can never be
    // cached separately, while the larger PNG portraits beside them stayed
    // files. Zero keeps one rule for every icon family we ship.
    assetsInlineLimit: 0,
    // Source maps, without the comment that points a browser at them, only
    // for the bundle a check run's Playwright suite plays: the suite's
    // coverage map (`tests/playwright/coverage.ts`, docs/testing.md) reads
    // them. A release bundle carries none.
    // @ts-expect-error process is a nodejs global
    sourcemap: process.env.RUESTMEISTER_SOURCEMAP ? ("hidden" as const) : false,
  },

  // Left to itself vite globs the tree for .html and feeds everything it finds
  // to the dep scanner — including SFC's built `dist*/index.html`, which are
  // self-contained BUNDLES, not source: Rust serves them at runtime
  // (`resolve_sfc_html`), the frontend never imports them. esbuild chokes on
  // their minified Prism regexes and the whole scan aborts ("Failed to scan for
  // dependencies"), taking dep pre-bundling with it. The same glob also drags
  // in build output under `target/` and `dist`.
  //
  // Keep these as NEGATIVE globs. Naming the entry positively
  // (`entries: ["index.html"]`) silences the scan too, but it makes the entry
  // list depend on how the root was spelled — which matters the moment the
  // checkout is reached through a junction. Excluding leaves vite's own
  // discovery in charge.
  optimizeDeps: {
    entries: [
      "**/*.html",
      "!**/SellfileCreator/dist*/**",
      "!**/SellfileCreator/tests/**",
      // plaCast's own app page: the app imports its viewer, never the page.
      "!**/plaCast/app/**",
      "!**/target/**",
      "!**/dist/**",
      "!**/src-tauri/resources/**",
    ],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri` and the build output.
      //
      // `target/` is NOT under `src-tauri/`: this is a cargo workspace whose
      // members are `src-tauri` and `crates/*`, so every artifact lands in the
      // root `target/`. Left watched, chokidar descends into
      // `target/debug/deps/` and calls watch() on `ruestmeister_lib.dll` at the
      // moment the linker has it open for writing — the resulting EBUSY is
      // emitted as an unhandled FSWatcher 'error', which kills node, takes the
      // dev server with it, and surfaces as the opaque "beforeDevCommand
      // terminated with a non-zero status code". It is a race, so it strikes
      // only when a rust rebuild and the watcher's walk overlap.
      //
      // `.claude/` holds agent worktrees, whole checkouts inside this one:
      // an agent's reset rewrote every file there and reloaded the running
      // app's page, ending a farm run mid-battle.
      ignored: ["**/src-tauri/**", "**/target/**", "**/.claude/**"],
    },
  },
}));
