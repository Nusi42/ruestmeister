/**
 * LAYOUT JUMPS: what moves, and for how long, when a page is opened or one of
 * its tabs is switched.
 *
 * Two forms. In the ordinary suite it is the FAST regression: per page the
 * opening (first visit and return visit) and the tabs in `FAST_TABS`, each
 * held to `BOUND_PX` / `BOUND_LS` (a screen is laid out before it is painted:
 * docs/ui-rules.md). `LAYOUT_JUMPS=1 npx playwright test layout-jumps.spec.ts
 * --project=chromium --workers=6` is the whole diagnosis below, which only
 * prints.
 *
 * What it does, per page (one test each, so they run in parallel): boots the
 * demo account on the mock with realistic backend latency, opens the page
 * (FIRST visit), clicks every tab it shows (first visit of the tab), leaves
 * for Home and comes back, clicks every tab again (RETURN visit). From the
 * click until nothing has changed for a while it samples the boxes of every
 * visible text-or-media element on each animation frame and reports
 *   - elements painted in one frame and moved or resized by more than 2 px in
 *     a later one (a "mover"),
 *   - the element that appeared in the very frame others moved in (the likely
 *     "pusher": new content that took room from painted content),
 *   - the browser's own layout-shift entries (`LS`; the browser discounts a
 *     shift within 500 ms of input, we count all of them),
 *   - the time of the last change (`settle`), which also catches content that
 *     arrives without moving anything.
 * Reduced motion is on and CSS transitions/animations are switched off, so
 * what is reported is layout, not a flight.
 *
 * Latency (the mock answers at once by default): `store_*` reads 10-30 ms,
 * every other command 80-150 ms (a bridge read: battle-engine.md measures
 * 60-160 ms for a call with results), `plugin:*` (events) at once. The jitter
 * is a hash of the command and its call number, so a run repeats. Env:
 * `JUMP_DELAY=0` turns it off (what the layout is when the wait is zero),
 * `JUMP_PAGES=^farm|^arena` picks pages, `JUMP_MIN=` the print threshold.
 *
 * Output: one `JUMP|` line per case on stdout (all of them; sort/grep it) and
 * the raw reports in test-results/layout-jumps/<page>.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "./fixtures";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  byArg,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  emitTauriEvent,
  mockTauri,
} from "./tauri-mock";
import { OPTIMIZER_DONE_EVENT, type OptimizerRunResult } from "../../src/api";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  DEMO_TEAM_IDS,
  demoArenaSavedTeams,
  demoBattle,
  demoBoard,
  demoClock,
  demoFarm,
  demoHeroStats,
  demoKits,
  demoRelicPlan,
  demoRelics,
  demoRun,
  demoSummons,
  demoTeams,
} from "./demo-account";

/** `LAYOUT_JUMPS=1`: the whole diagnosis (every tab, both visits, a table).
 *  Without it the file is the FAST regression form: each page's opening (first
 *  and return visit) plus the tabs named in `FAST_TABS`, held to a bound. */
const FULL = process.env.LAYOUT_JUMPS === "1";
/** The fast form's bounds: a screen is laid out before it is painted, so what
 *  it moves afterwards is none. Generous (the figures below are the ones the
 *  unfixed app showed: LS 0.04-0.34 and 96-1127 px), because a late frame under
 *  load moves a hint by a few px. */
const BOUND_PX = 60;
const BOUND_LS = 0.02;
/** Tabs the fast form also visits, where a jump once lived. */
const FAST_TABS: Record<string, string[]> = { teams: ["Gear"] };

const DELAY = process.env.JUMP_DELAY !== "0";
const ONLY = process.env.JUMP_PAGES ? new RegExp(process.env.JUMP_PAGES) : null;
/** A case is printed in the short table when its biggest move is at least this
 *  many px, or its LS is at least 0.01. */
const MIN_PX = Number(process.env.JUMP_MIN ?? 8);
const OUT = "test-results/layout-jumps";
const APP_VERSION = /^version = "([^"-]+)/m.exec(readFileSync("Cargo.toml", "utf8"))![1]!;

test.use({
  viewport: { width: 1920, height: 1001 },
  colorScheme: "dark",
  reducedMotion: "reduce",
});

/** [page id, the nav button's name]. The Sellfile Creator is a frame of
 *  another app and is left out. */
const PAGES: [string, RegExp][] = [
  ["home", /^Home$/],
  ["battle", /^Battle$/],
  ["routine", /^Routine$/],
  ["farm", /^Farm/],
  ["summons", /^Shard Tracker$/],
  ["arena", /^Arena stats$/],
  ["champions", /^Champions$/],
  ["gear", /^Gear$/],
  ["relics", /^Relics$/],
  ["optimizer", /^Optimizer$/],
  ["index", /^Index$/],
  ["places", /^Places$/],
  ["teams", /^Teams$/],
  ["settings", /^Settings$/],
];

async function boot(page: Page) {
  const farm = demoFarm();
  await demoClock(page);
  const championId = DEMO_TEAM_IDS[0]!;
  const config = defaultConfigForTest();
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      app_version: APP_VERSION,
      get_config: { ...config, about: { ...config.about, seen_version: APP_VERSION } },
      store_get: { ...farm.store_get, teams: demoTeams(), ui: { lastChampionId: championId } },
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: Date.now() - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: demoBoard(),
      hero_search: farm.hero_search,
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
      resource_ids: demoBoard().resources,
      summons: demoSummons(),
      relic_inventory: demoRelics(),
      store_relic_plan: demoRelicPlan(),
      arena_saved_teams: demoArenaSavedTeams(),
      leveling_now: farm.leveling_now,
      store_load_family: farm.store_load_family,
      ...demoBattle(),
    },
  });
  // Latency, wrapped round the mock's invoke (installed after it).
  await page.addInitScript((delay: boolean) => {
    const w = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (c: string, a?: unknown, o?: unknown) => Promise<unknown> };
    };
    const inner = w.__TAURI_INTERNALS__.invoke;
    const seen: Record<string, number> = {};
    const hash = (s: string) => {
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
      return (h >>> 0) % 1000;
    };
    w.__TAURI_INTERNALS__.invoke = (cmd, args, opts) => {
      if (cmd.startsWith("plugin:")) return inner(cmd, args, opts);
      const started = performance.now();
      const note = <T>(v: T): T => {
        const log = ((window as unknown as { __jrCalls?: unknown[] }).__jrCalls ??= []);
        log.push({ cmd, s: started, e: performance.now() });
        return v;
      };
      if (!delay) return inner(cmd, args, opts).then(note);
      const n = (seen[cmd] = (seen[cmd] ?? 0) + 1);
      const j = hash(`${cmd}#${n}`) / 1000;
      const ms = cmd.startsWith("store_") ? 10 + j * 20 : 80 + j * 70;
      return new Promise((r) => {
        setTimeout(r, ms);
      })
        .then(() => inner(cmd, args, opts))
        .then(note);
    };
    // The recorder: every frame, the box of each text-or-media element of the page body.
    type Box = { x: number; y: number; w: number; h: number; txt: string };
    type Rec = {
      t0: number;
      lastChange: number;
      frame: number;
      prev: Map<Element, Box>;
      ids: WeakMap<Element, number>;
      firstSeen: Map<number, number>;
      info: Map<number, string>;
      movers: Map<
        number,
        { px: number; at: number; dx: number; dy: number; dw: number; dh: number }
      >;
      pushers: Map<number, { at: number; n: number }>;
      ls: number;
      lsN: number;
      stop: boolean;
      po: PerformanceObserver | null;
    };
    let rec: Rec | null = null;
    let nextId = 1;
    const describe = (el: Element) => {
      const h = el as HTMLElement;
      const cls = [...el.classList]
        .filter((c) => /^(Mui|rm-)/.test(c))
        .slice(0, 2)
        .join(".");
      const id =
        h.dataset?.testid ?? el.getAttribute("aria-label") ?? el.getAttribute("role") ?? "";
      const txt = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 28);
      return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${id ? `[${id.slice(0, 24)}]` : ""} "${txt}"`;
    };
    const sample = (): Map<Element, Box> => {
      const out = new Map<Element, Box>();
      const root = document.querySelector("[data-page-body]");
      if (!root) return out;
      const vw = innerWidth;
      const vh = innerHeight;
      for (const el of root.querySelectorAll("*")) {
        const tag = el.tagName;
        let paints = el.childElementCount === 0;
        if (!paints) {
          for (const n of el.childNodes)
            if (n.nodeType === 3 && n.textContent!.trim()) {
              paints = true;
              break;
            }
        }
        if (!paints && tag !== "IMG" && tag !== "CANVAS") continue;
        if (tag === "STYLE" || tag === "SCRIPT") continue;
        // An invisible hit-area (a chart's hover rect, fill alpha 0) is no content.
        if (tag === "rect" && /,\s*0(\.0+)?\)$/.test(el.getAttribute("fill") ?? "")) continue;
        // The click's ripple and the tab strip's indicator are intended motion.
        if (el.closest(".MuiTouchRipple-root, .MuiTabs-indicator")) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue;
        if (
          !(el as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
          continue;
        out.set(el, { x: r.x, y: r.y, w: r.width, h: r.height, txt: el.textContent ?? "" });
      }
      return out;
    };
    const w2 = window as unknown as Record<string, unknown>;
    w2.__jrStart = () => {
      const r: Rec = {
        t0: -1,
        lastChange: performance.now(),
        frame: 0,
        prev: sample(),
        ids: new WeakMap(),
        firstSeen: new Map(),
        info: new Map(),
        movers: new Map(),
        pushers: new Map(),
        ls: 0,
        lsN: 0,
        stop: false,
        po: null,
      };
      rec = r;
      for (const el of r.prev.keys()) {
        r.ids.set(el, nextId++);
      }
      r.po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          const v = (e as unknown as { value: number }).value;
          if (r.t0 >= 0) {
            r.ls += v;
            r.lsN++;
          }
        }
      });
      r.po.observe({ type: "layout-shift", buffered: false });
      document.addEventListener(
        "click",
        () => {
          if (r.t0 < 0) {
            r.t0 = performance.now();
            r.lastChange = r.t0;
          }
        },
        { capture: true, once: true },
      );
      const tick = () => {
        if (r.stop) return;
        const now = performance.now();
        r.frame++;
        const cur = sample();
        let changed = false;
        const newOnes: number[] = [];
        let movedNow = 0;
        for (const [el, b] of cur) {
          let id = r.ids.get(el);
          const p = r.prev.get(el);
          if (id === undefined) {
            id = nextId++;
            r.ids.set(el, id);
          }
          if (!p) {
            if (!r.firstSeen.has(id)) {
              r.firstSeen.set(id, now);
              r.info.set(id, describe(el));
            }
            if (!r.prev.has(el)) newOnes.push(id);
            changed = true;
            continue;
          }
          const dx = b.x - p.x;
          const dy = b.y - p.y;
          const dw = b.w - p.w;
          const dh = b.h - p.h;
          // A text that CHANGED is allowed to change its own width: that is the
          // content, not a jump (its neighbours' moves still count).
          const px = Math.max(
            Math.abs(dx),
            Math.abs(dy),
            b.txt === p.txt ? Math.abs(dw) : 0,
            Math.abs(dh),
          );
          if (px > 0.5) changed = true;
          if (px > 2 && r.t0 >= 0) {
            movedNow++;
            if (!r.info.has(id)) r.info.set(id, describe(el));
            const m = r.movers.get(id);
            if (!m || px > m.px) r.movers.set(id, { px, at: now - r.t0, dx, dy, dw, dh });
          }
        }
        if (r.prev.size !== cur.size) changed = true;
        if (movedNow > 0 && r.t0 >= 0) {
          // The pusher: the largest-area element new in this frame.
          let best = -1;
          let area = 0;
          for (const [el, b] of cur)
            if (!r.prev.has(el) && b.w * b.h > area) {
              area = b.w * b.h;
              best = r.ids.get(el)!;
            }
          if (best >= 0) r.pushers.set(best, { at: now - r.t0, n: movedNow });
        }
        if (changed && r.t0 >= 0) r.lastChange = now;
        r.prev = cur;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    w2.__jrFinish = async () => {
      const r = rec!;
      for (;;) {
        const now = performance.now();
        if (r.t0 >= 0 && ((now - r.lastChange > 700 && now - r.t0 > 900) || now - r.t0 > 5000))
          break;
        await new Promise((res) => {
          setTimeout(res, 50);
        });
      }
      r.stop = true;
      r.po?.disconnect();
      const pick = (id: number) => r.info.get(id) ?? "?";
      const movers = [...r.movers].sort((a, b) => b[1].px - a[1].px);
      const calls = (
        (window as unknown as { __jrCalls?: { cmd: string; s: number; e: number }[] }).__jrCalls ??
        []
      )
        .filter((c) => c.e >= r.t0)
        .map((c) => `${c.cmd}@${Math.round(c.s - r.t0)}-${Math.round(c.e - r.t0)}`);
      (window as unknown as { __jrCalls?: unknown[] }).__jrCalls = [];
      return {
        calls,
        settleMs: Math.round(r.lastChange - r.t0),
        ls: Math.round(r.ls * 10000) / 10000,
        lsN: r.lsN,
        moverCount: movers.length,
        maxPx: Math.round(movers[0]?.[1].px ?? 0),
        top: movers.slice(0, 4).map(([id, m]) => ({
          what: pick(id),
          px: Math.round(m.px),
          dx: Math.round(m.dx),
          dy: Math.round(m.dy),
          dw: Math.round(m.dw),
          dh: Math.round(m.dh),
          at: Math.round(m.at),
        })),
        pushers: [...r.pushers]
          .sort((a, b) => b[1].n - a[1].n)
          .slice(0, 3)
          .map(([id, p]) => ({ what: pick(id), at: Math.round(p.at), moved: p.n })),
      };
    };
  }, DELAY);
  // No transitions: the figures are layout, not a flight.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const s = document.createElement("style");
      s.textContent =
        "*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}";
      document.head.append(s);
    });
  });
  await page.goto("/");
  await expect(page.getByRole("navigation")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
}

type Report = {
  calls: string[];
  settleMs: number;
  ls: number;
  lsN: number;
  moverCount: number;
  maxPx: number;
  top: { what: string; px: number; dx: number; dy: number; dw: number; dh: number; at: number }[];
  pushers: { what: string; at: number; moved: number }[];
};
type Row = Report & { page: string; tab: string; visit: "first" | "return" };

async function measure(page: Page, click: () => Promise<void>, label = ""): Promise<Report> {
  await page.evaluate(() => (window as unknown as { __jrStart: () => void }).__jrStart());
  await click();
  // JUMP_SHOTS=1: back-to-back screenshots after the click (each costs ~50-100
  // ms, so the figures of that run are slower; use it to LOOK, not to measure).
  if (process.env.JUMP_SHOTS === "1") {
    mkdirSync(`${OUT}/shots`, { recursive: true });
    const t0 = Date.now();
    for (let i = 0; i < 6; i++)
      await page.screenshot({
        path: `${OUT}/shots/${label.replace(/[^\w]+/g, "_")}-${i}-${Date.now() - t0}ms.png`,
      });
  }
  return page.evaluate(() =>
    (window as unknown as { __jrFinish: () => Promise<Report> }).__jrFinish(),
  );
}

const line = (r: Row) => {
  const mv = r.top
    .slice(0, 2)
    .map((m) => `${m.what} d(${m.dx},${m.dy},${m.dw},${m.dh})@${m.at}`)
    .join(" ; ");
  const push = r.pushers[0]
    ? ` | push: ${r.pushers[0].what}@${r.pushers[0].at}(${r.pushers[0].moved})`
    : "";
  return `JUMP${r.maxPx >= MIN_PX || r.ls >= 0.01 ? "!" : "|"}${r.page.padEnd(9)}|${r.tab.padEnd(26)}|${r.visit.padEnd(6)}|LS ${r.ls.toFixed(3)}|max ${String(r.maxPx).padStart(4)}px|n ${String(r.moverCount).padStart(3)}|settle ${String(r.settleMs).padStart(4)}ms|${mv}${push}${r.maxPx >= MIN_PX || r.ls >= 0.01 ? ` | calls: ${r.calls.join(" ")}` : ""}`;
};

async function tabNames(page: Page): Promise<string[]> {
  return page.locator("[data-page-body] [role=tab]").evaluateAll((els) =>
    els
      .filter(
        (e) => (e as HTMLElement).checkVisibility() && e.getAttribute("aria-disabled") !== "true",
      )
      .map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim())
      .filter(Boolean),
  );
}

for (const [id, navName] of PAGES) {
  if (ONLY && !ONLY.test(id)) continue;
  test(`jumps: ${id}`, async ({ page }) => {
    test.setTimeout(FULL ? PLAYWRIGHT_TIMEOUTS.layoutJumps : PLAYWRIGHT_TIMEOUTS.testLong);
    await boot(page);
    const rows: Row[] = [];
    const nav = (name: RegExp) => () =>
      page.getByRole("navigation").getByRole("button", { name }).click();
    const tab = (name: string) => () =>
      page.locator("[data-page-body]").getByRole("tab", { name, exact: true }).first().click();
    const settle = async () => {
      await page.waitForTimeout(900);
    };
    const toHome = async () => {
      await page
        .getByRole("navigation")
        .getByRole("button", { name: /^Home$/ })
        .click();
      await settle();
    };

    if (id !== "home") {
      // FIRST visit.
      rows.push({
        page: id,
        tab: "(open)",
        visit: "first",
        ...(await measure(page, nav(navName), `${id}-open`)),
      });
    } else {
      // Home is where the boot lands; its first visit is the boot's own, so
      // leave and come back once for a measurable switch.
      await page
        .getByRole("navigation")
        .getByRole("button", { name: /^Settings$/ })
        .click();
      await settle();
      rows.push({
        page: id,
        tab: "(open)",
        visit: "first",
        ...(await measure(page, nav(navName), `${id}-open`)),
      });
    }
    await settle();
    if (id === "optimizer") {
      const run = demoRun(DEMO_TEAM_IDS[0]!);
      const done = {
        accountId: DEMO_ACCOUNT_ID,
        championId: DEMO_TEAM_IDS[0]!,
        elapsedMs: 41_000,
        outcome: {
          builds: run.builds,
          evaluated: 48_200_000,
          checked: 9_100_000,
          complete: true,
          reduction: [],
        },
        pool: DEFAULT_RESPONSES.optimizer_pool_preview,
        currentDamage: null,
        currentScore: run.currentScore,
      } as unknown as OptimizerRunResult;
      await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, done);
    }
    // Every tab the page shows, and the ones those show (bounded).
    const visited: string[] = [];
    for (let guard = 0; guard < 14; guard++) {
      const next = (await tabNames(page)).find(
        (n) => !visited.includes(n) && (FULL || (FAST_TABS[id] ?? []).includes(n)),
      );
      if (!next) break;
      visited.push(next);
      const selected = await page
        .locator("[data-page-body]")
        .getByRole("tab", { name: next, exact: true })
        .first()
        .getAttribute("aria-selected");
      if (selected === "true") continue;
      rows.push({
        page: id,
        tab: next,
        visit: "first",
        ...(await measure(page, tab(next), `${id}-${next}`)),
      });
      await settle();
    }
    // RETURN visit: leave, come back, click every tab again.
    await toHome();
    if (id === "home") {
      await page
        .getByRole("navigation")
        .getByRole("button", { name: /^Settings$/ })
        .click();
      await settle();
    }
    rows.push({
      page: id,
      tab: "(open)",
      visit: "return",
      ...(await measure(page, nav(navName), `${id}-open`)),
    });
    await settle();
    for (const n of FULL ? visited : []) {
      const selected = await page
        .locator("[data-page-body]")
        .getByRole("tab", { name: n, exact: true })
        .first()
        .getAttribute("aria-selected");
      if (selected === "true") continue;
      rows.push({
        page: id,
        tab: n,
        visit: "return",
        ...(await measure(page, tab(n), `${id}-ret-${n}`)),
      });
      await settle();
    }
    if (FULL) {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(`${OUT}/${id}.json`, JSON.stringify(rows, null, 1));
    }
    for (const r of rows) console.log(line(r));
    if (!FULL)
      for (const r of rows) {
        const what = `${r.page} / ${r.tab} / ${r.visit}: ${line(r)}`;
        expect(r.maxPx, what).toBeLessThanOrEqual(BOUND_PX);
        expect(r.ls, what).toBeLessThanOrEqual(BOUND_LS);
      }
  });
}
