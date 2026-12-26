/**
 * The suite's `test` and `expect`: an auto-applied crash guard, the opt-in
 * page clock, the warm browser a test's page opens in, and `expect.poll`'s
 * suite-wide interval.
 *
 * ## Why every spec imports from here rather than from `@playwright/test`
 *
 * A React render that THROWS blanks the screen without failing an assertion
 * that only looks for text — the page simply has none, so `toHaveCount(0)`
 * and `not.toBeVisible()` pass on a dead page, and even a positive assertion
 * fails with a timeout that reads as a locator problem rather than a crash.
 * Two crashes reached the user this way (a stale backend payload
 * decoded in a render, then a module-init order bug tsc cannot see) with
 * every spec green.
 *
 * The guard was first written by hand inside one spec's `openGear`. That
 * only ever covers the page that helper opens, and every other spec keeps
 * the same blind spot — so it lives here instead, as an AUTO fixture: no
 * spec has to remember it, and a new spec file gets it by importing `test`
 * the way it already does.
 *
 * Nothing else belongs in this module but the page clock, the warm browser
 * (`context` below), the coverage hook (`coverage.ts`) and the `expect`
 * default. The backend mock stays in `tauri-mock.ts`; this is the seam
 * that makes an uncaught page error fail the test it happened in.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  test as playwrightTest,
  expect as baseExpect,
  type BrowserContext,
  type PlaywrightTestArgs,
  type PlaywrightTestOptions,
  type PlaywrightWorkerArgs,
  type PlaywrightWorkerOptions,
  type TestType,
} from "@playwright/test";
import { ONE_ENTRY_MENU } from "../../src/oneEntryMenu";
import { coverPage } from "./coverage";

/**
 * Uncaught page errors that a spec deliberately provokes and does not want
 * to fail on. Matched against the error's message.
 *
 * Empty on purpose: the app is expected to survive every payload the mock
 * can hand it (see the "older backend payload" spec), so an entry here is a
 * claim that a throw is CORRECT — write the reason beside it.
 */
const ALLOWED: RegExp[] = [];

/** The contexts {@link test}'s `context` handed out warm. */
const warm = new WeakSet<BrowserContext>();

/**
 * Playwright's own fixtures behind its public ones: the context options it
 * merged for this test, the factory of its fresh context, and its launch
 * options. Named here because `context` below falls back on exactly what
 * Playwright would have done.
 */
type Internals = {
  _combinedContextOptions: Record<string, unknown> & {
    viewport?: { width: number; height: number } | null;
  };
  _contextFactory: () => Promise<{ context: BrowserContext; close: () => Promise<void> }>;
};
type WorkerInternals = { _browserOptions: Record<string, unknown> };
const base = playwrightTest as unknown as TestType<
  PlaywrightTestArgs & PlaywrightTestOptions & Internals,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions & WorkerInternals
>;

/**
 * What a test may change on its CONTEXT (not its page): any call marks the
 * warm context spent, and it is closed after the test instead of handed on.
 * The clock is the context's too (`page.clock` is `context.clock`), so every
 * clock call counts.
 */
const CONTEXT_WRITES = [
  "addInitScript",
  "exposeBinding",
  "exposeFunction",
  "grantPermissions",
  "route",
  "routeFromHAR",
  "routeWebSocket",
  "setExtraHTTPHeaders",
  "setGeolocation",
  "setHTTPCredentials",
  "setOffline",
  "on",
  "once",
  "addListener",
  "prependListener",
] as const;

/** Wraps every write of {@link CONTEXT_WRITES} and the clock on `context`
 *  until `restore`; `spent` says whether the test made one. */
function watchWrites(context: BrowserContext) {
  let spent = false;
  const undo: (() => void)[] = [];
  const wrap = (owner: object, name: string) => {
    const target = owner as Record<string, unknown>;
    const original = target[name];
    if (typeof original !== "function") return;
    target[name] = function (this: unknown, ...args: unknown[]) {
      spent = true;
      return (original as (...a: unknown[]) => unknown).apply(this, args);
    };
    undo.push(() => delete target[name]);
  };
  for (const name of CONTEXT_WRITES) wrap(context, name);
  const clock = context.clock;
  for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(clock)))
    if (name !== "constructor") wrap(clock, name);
  return {
    spent: () => spent,
    restore: () => undo.forEach((u) => u()),
  };
}

/** One warm browser of a worker: its profile folder, and the context while
 *  it runs (none after a test spent it; the next test relaunches it). */
type WarmProfile = { dir: string; context: Promise<BrowserContext> | null };
/** The warm browsers of one worker, one per set of context options. */
type Warm = Map<string, WarmProfile>;

export const test = base.extend<
  { crashGuard: void; pageClock: boolean; freshContext: boolean },
  { warmContexts: Warm }
>({
  /**
   * `test.use({ freshContext: true })` opens the spec's pages in a new
   * browser context, the way Playwright does by default, instead of in the
   * worker's warm one (see `context`). Say why beside it. Nothing needs it
   * today: what a test can leave behind in a warm context is wiped, or the
   * context is closed after it.
   */
  freshContext: [false, { option: true }],
  warmContexts: [
    // Playwright reads a fixture's dependencies off this pattern; it needs none.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const warm: Warm = new Map();
      await use(warm);
      for (const profile of warm.values()) {
        await (await profile.context)?.close();
        // The browser may hold its log a moment longer than it runs.
        await rm(profile.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
      }
    },
    { scope: "worker" },
  ],
  /**
   * The test's browser context: a WARM one the worker keeps, not a new one.
   *
   * Most of a test's start was the browser compiling the 8 MB bundle: ~420 ms
   * of every `goto`. A new context is incognito and keeps no compiled code,
   * so every test paid that again. A persistent context keeps V8's code
   * cache on disk: from its third load on, `goto` takes ~100-150 ms.
   *
   * Nothing of the app is shared: each test still gets a NEW page — a fresh
   * document, fresh modules, its own mock — and before it loads anything the
   * origin's storage is wiped (`page` below) and the cookies cleared. The
   * test's pages are closed after it. A test that writes to the context
   * itself ({@link CONTEXT_WRITES}, the clock) spends it: it is closed after
   * the test, and the next test launches the browser again on the same
   * profile, whose code cache is still on disk (~150 ms, less than a cold
   * load). One warm browser per set of context options (`colorScheme`,
   * `locale`…; the viewport is set on the page). A fresh context instead:
   * `freshContext`, a retry (so its trace is recorded), video.
   */
  context: async (
    {
      _contextFactory,
      _combinedContextOptions,
      _browserOptions,
      playwright,
      browserName,
      warmContexts,
      freshContext,
      video,
      actionTimeout,
      navigationTimeout,
    },
    use,
    testInfo,
  ) => {
    const videoMode = typeof video === "string" ? video : video.mode;
    if (freshContext || testInfo.retry > 0 || videoMode !== "off") {
      const { context, close } = await _contextFactory();
      await use(context);
      await close();
      return;
    }
    const { viewport, ...options } = _combinedContextOptions;
    const key = JSON.stringify(options);
    let profile = warmContexts.get(key);
    if (!profile) {
      profile = { dir: await mkdtemp(join(tmpdir(), "ruestmeister-pw-")), context: null };
      warmContexts.set(key, profile);
    }
    const launched = (profile.context ??= playwright[browserName].launchPersistentContext(
      profile.dir,
      { ..._browserOptions, ...options, viewport },
    ));
    const context = await launched;
    await Promise.all(context.pages().map((p) => p.close()));
    await context.clearCookies();
    context.setDefaultTimeout(actionTimeout || 0);
    context.setDefaultNavigationTimeout(navigationTimeout || 0);
    warm.add(context);
    let closed = false;
    const onClose = () => (closed = true);
    context.once("close", onClose);
    const watch = watchWrites(context);
    await use(context);
    watch.restore();
    context.off("close", onClose);
    if (closed || watch.spent()) {
      profile.context = null;
      await context.close();
    } else {
      await Promise.all(context.pages().map((p) => p.close()));
    }
  },

  /**
   * `test.use({ pageClock: true })` runs a spec file's pages on Playwright's
   * clock. Installed, it changes nothing by itself: time still flows at its
   * own pace. What it adds is `page.clock.runFor(ms)`, which fires the page's
   * timers for `ms` of page time at once — so a spec that waits out the app's
   * own window (a debounce, a convergence window, a retry delay) advances the
   * clock instead of sleeping through it. Reach for it instead of
   * `page.waitForTimeout`.
   *
   * Opt-in, not suite-wide: the fake timers cost every page about a tenth of
   * its run time (measured: the whole suite 2560 s → 2860 s of
   * test time), which only pays where a spec actually skips a wait.
   * Installed here, before the spec's first `goto`, because the clock must be
   * in place before the app reads the time at all.
   */
  pageClock: [false, { option: true }],
  page: async ({ page, pageClock, context, _combinedContextOptions, baseURL }, use, testInfo) => {
    if (warm.has(context)) {
      // A warm context: what an earlier test stored is wiped before this
      // one's page loads anything, and its viewport is this test's own.
      const cdp = await context.newCDPSession(page);
      await cdp.send("Storage.clearDataForOrigin", {
        origin: new URL(baseURL!).origin,
        storageTypes: "local_storage,indexeddb,cache_storage,service_workers,file_systems,websql",
      });
      await cdp.detach();
      const viewport = _combinedContextOptions.viewport;
      if (viewport) await page.setViewportSize(viewport);
    }
    if (pageClock) await page.clock.install();
    // What the test runs, for check:quick's choice of specs (coverage.ts).
    const covered = await coverPage(page);
    await use(page);
    await covered?.(testInfo);
  },
  crashGuard: [
    async ({ page }, use) => {
      const crashes: string[] = [];
      page.on("pageerror", (e) => {
        const message = e.message || String(e);
        if (!ALLOWED.some((re) => re.test(message))) crashes.push(message);
      });
      // A menu of one row (`RowMenu`): one entry is not a menu, that verb is
      // a visible button (docs/ui-rules.md, "One entry is not a menu").
      page.on("console", (m) => {
        if (m.type() === "error" && m.text().startsWith(ONE_ENTRY_MENU)) crashes.push(m.text());
      });
      await use();
      // AFTER the test body, so a crash on the very last interaction still
      // fails — and a spec that ends while the page is idle is checked too.
      baseExpect(crashes, `the page threw:\n${crashes.join("\n")}`).toEqual([]);
    },
    { auto: true },
  ],
});

/**
 * How often `expect.poll` asks again, unless a call says otherwise.
 *
 * Playwright's own default backs off to 100, 250, 500 and then 1000 ms
 * between asks, so a poll that misses its first two checks sleeps up to a
 * full second after the answer is already there. Against a mocked backend
 * that answers at once, that sleep is pure waiting: each ask is one
 * `page.evaluate`, cheap enough to repeat every 50 ms.
 */
const POLL_INTERVALS = [50];

type Expect = typeof baseExpect;

/** `expect.poll`, asking every {@link POLL_INTERVALS} unless a call says otherwise. */
const poll: Expect["poll"] = (generator, messageOrOptions) => {
  const options =
    typeof messageOrOptions === "string" ? { message: messageOrOptions } : messageOrOptions;
  return baseExpect.poll(generator, {
    ...options,
    intervals: options?.intervals ?? POLL_INTERVALS,
  });
};

/** Playwright's `expect`, with {@link poll} in place of its own. */
const expect: Expect = new Proxy(baseExpect, {
  get: (target, prop, receiver) => (prop === "poll" ? poll : Reflect.get(target, prop, receiver)),
});

export { expect };
export type { Page, Locator } from "@playwright/test";
