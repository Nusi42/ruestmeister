/**
 * LAYOUT PARITY: German keeps the English layout (a
 * break that English has, German may have too; a wrap, a clip or a row that
 * grows only in German is a bug, in most cases).
 *
 * Opt-in: `LAYOUT_PARITY=<out folder> npx playwright test layout-parity.spec.ts`.
 * An ordinary run skips the file — the findings are work for a translator,
 * never a red build. `LAYOUT_PARITY_DE_OVERRIDES=<file.json>` lays
 * `{ "<key>": "<German>" }` over the German catalog of the served bundle, so a
 * proposed wording is measured before it lands. Details: docs/testing.md,
 * "Layout parity".
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  byArg,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  emitTauriEvent,
  mockTauri,
} from "./tauri-mock";
import { OPTIMIZER_DONE_EVENT } from "../../src/api";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  DEMO_TEAM_IDS,
  demoHeroSearch,
  demoHeroStats,
  demoKits,
  demoRun,
  demoStore,
  demoTeams,
} from "./demo-account";
import deDE from "../../src/i18n/catalogs/de-DE";

const OUT = process.env.LAYOUT_PARITY;
const OVERRIDES = process.env.LAYOUT_PARITY_DE_OVERRIDES;
/** Only the pages (and boots) whose id matches, e.g. `^p05` or `^optTeam`:
 *  every view under a matching one is measured (a quicker re-measure). */
const ONLY = process.env.LAYOUT_PARITY_PAGES ? new RegExp(process.env.LAYOUT_PARITY_PAGES) : null;
test.skip(!OUT, "layout parity: LAYOUT_PARITY=<out folder>");

/** The user's two screens, app window maximised. */
const SCREENS = {
  A: { viewport: { width: 1920, height: 1001 }, deviceScaleFactor: 2 },
  B: { viewport: { width: 2194, height: 1155 }, deviceScaleFactor: 1.75 },
} as const;
type Lang = "en-US" | "de-DE";

/** How many popups, hovers and expanders one view tries at most. */
const CAP = { popups: 40, menuItems: 12, hovers: 30, expand: 60 };

/** One text-holding element as rendered. */
type Measure = {
  path: string;
  text: string;
  lines: number;
  /** How its text is cut, if it is: an ellipsis, a line clamp, an ancestor. */
  clip: string | null;
  /** Nearest flex row (or toolbar) around it. */
  box: { path: string; w: number; h: number; over: boolean } | null;
};
/** A wrapping flex (or grid) container: the line each child stands on. */
type WrapRows = { path: string; rows: number[]; texts: string[] };
/** A card, dialog, toolbar or scroller: its height and sideways overflow. */
type Frame = { path: string; h: number; over: boolean; text: string };
type View = {
  id: string;
  label: string;
  kind: "page" | "popup" | "hover";
  items: Measure[];
  wraps: WrapRows[];
  frames: Frame[];
  /** The whole window scrolls sideways. */
  docOver: boolean;
};

// ---- overrides: the served bundle's German literals, rewritten -----------

/** The JS literal starting at `at` (a quote), and where it ends. */
function literalAt(src: string, at: number): string | null {
  const q = src[at];
  if (q !== '"' && q !== "'" && q !== "`") return null;
  for (let i = at + 1; i < src.length; i++) {
    if (src[i] === "\\") i++;
    else if (src[i] === q) return src.slice(at, i + 1);
  }
  return null;
}

/** `src` with each overridden key's GERMAN literal replaced (the English one
 *  under the same key is left alone: its value differs). */
export function applyOverrides(src: string, overrides: Record<string, string>): string {
  const de = deDE as Record<string, string | undefined>;
  for (const [key, next] of Object.entries(overrides)) {
    const needle = `"${key}":`;
    for (let at = src.indexOf(needle); at >= 0; at = src.indexOf(needle, at + 1)) {
      const lit = literalAt(src, at + needle.length);
      if (!lit) continue;
      // Our own build's string literal; evaluating it is the decode.
      const value = new Function(`return ${lit}`)() as string;
      if (value !== de[key]) continue;
      src =
        src.slice(0, at + needle.length) +
        JSON.stringify(next) +
        src.slice(at + needle.length + lit.length);
    }
  }
  return src;
}

async function routeOverrides(ctx: BrowserContext) {
  if (!OVERRIDES) return;
  const overrides = JSON.parse(readFileSync(OVERRIDES, "utf8")) as Record<string, string>;
  await ctx.route(/\/assets\/[^/]+\.js$/, async (route) => {
    const res = await route.fetch();
    route.fulfill({ response: res, body: applyOverrides(await res.text(), overrides) });
  });
}

// ---- booting ---------------------------------------------------------------

/** A routine with one step of each kind, so every step's dialog can open. */
const ROUTINES = {
  list: [
    {
      id: "r1",
      name: "Daily",
      steps: [
        { id: "s1", k: "team", teamId: "demo-cb", times: 3 },
        { id: "s2", k: "arena", kind: "classic", teamIds: DEMO_TEAM_IDS.slice(0, 4) },
        { id: "s3", k: "arena", kind: "tagTeam", teamIds: [] },
        { id: "s4", k: "clanBoss" },
        { id: "s5", k: "grimForest" },
        { id: "s6", k: "liveArena" },
        { id: "s7", k: "cursedCity" },
      ],
    },
  ],
  currentId: "r1",
};

function overrides(store: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const board = DEFAULT_RESPONSES.account_board as Record<string, unknown>;
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const config = defaultConfigForTest();
  return {
    get_config: { ...config, about: { seen_version: "1.2.3" } },
    store_get: {
      ...demoStore(),
      teams: demoTeams(),
      ui: { lastChampionId: DEMO_TEAM_IDS[0] },
      ...store,
    },
    store_load_family: byArg("family", { arenaLog: null, routines: ROUTINES }),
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
    account_board: { ...board, account: DEMO_ACCOUNT_VIEW },
    hero_search: demoHeroSearch(),
    hero_stats: demoHeroStats(),
    hero_kit: byArg("typeId", demoKits()),
    ...extra,
  };
}

type Boot = { store?: Record<string, unknown>; extra?: Record<string, unknown> };

async function open(browser: Browser, screen: keyof typeof SCREENS, lang: Lang, boot: Boot = {}) {
  const ctx = await browser.newContext({ ...SCREENS[screen], colorScheme: "dark" });
  if (lang === "de-DE") await routeOverrides(ctx);
  const page = await ctx.newPage();
  await page.addInitScript((l) => localStorage.setItem("ruestmeister.lang", l), lang);
  await mockTauri(page, { overrides: overrides(boot.store, boot.extra) });
  await page.goto("/");
  await page.locator("nav").first().getByRole("button").first().waitFor();
  return { ctx, page };
}

// ---- measuring ---------------------------------------------------------------

/** Every visible element under `scope` (the last match; the body when null)
 *  that holds text itself, measured; and the wrapping rows and frames around
 *  them. Runs in the page. */
function measure(scope: string | null): Omit<View, "id" | "label" | "kind"> {
  const pathOf = (el: Element): string => {
    const parts: string[] = [];
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
      const p: Element | null = n.parentElement;
      const i = p ? Array.prototype.indexOf.call(p.children, n) : 0;
      parts.unshift(`${n.tagName.toLowerCase()}:${i}`);
    }
    return parts.join(">");
  };
  const textOf = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const scrolls = (v: string) => v === "auto" || v === "scroll";
  const hides = (v: string) => v === "hidden" || v === "clip";
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.opacity !== "0";
  };
  const rowBox = (el: Element): Measure["box"] => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const row = cs.display.includes("flex") && cs.flexDirection.startsWith("row");
      if (row || n.getAttribute("role") === "toolbar") {
        const r = n.getBoundingClientRect();
        return {
          path: pathOf(n),
          w: Math.round(r.width),
          h: Math.round(r.height),
          over: n.scrollWidth > n.clientWidth + 1 && cs.overflowX !== "visible",
        };
      }
    }
    return null;
  };
  /** The cut on this text: its own ellipsis or clamp, or an ancestor that
   *  hides (not scrolls) the part that does not fit. */
  const clipOf = (el: Element, cs: CSSStyleDeclaration, rect: DOMRect | null): string | null => {
    if (cs.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 1) return "clamp";
    if (hides(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) return "ellipsis";
    if (!rect) return null;
    for (let a = el.parentElement, d = 0; a && a !== document.body && d < 8; a = a.parentElement) {
      d++;
      const s = getComputedStyle(a);
      if (s.webkitLineClamp !== "none" && a.scrollHeight > a.clientHeight + 1) return "clamp";
      const ar = a.getBoundingClientRect();
      // A scroller shows a word cut at its edge (a tab row's last tab).
      if (
        (scrolls(s.overflowX) || hides(s.overflowX)) &&
        a.scrollWidth > a.clientWidth + 1 &&
        ((rect.left < ar.right - 1 && rect.right > ar.right + 1) ||
          (rect.right > ar.left + 1 && rect.left < ar.left - 1))
      )
        return "cut at its scroller's edge";
      // Past a scroller, what does not fit scrolls: no cut.
      if (scrolls(s.overflowX) || scrolls(s.overflowY)) return null;
      if (hides(s.overflowX) && (rect.right > ar.right + 1 || rect.left < ar.left - 1))
        return "cut by its box";
      if (hides(s.overflowY) && rect.bottom > ar.bottom + 1 && rect.top < ar.bottom)
        return "cut by its box";
    }
    return null;
  };
  const root =
    scope == null ? document.body : ([...document.querySelectorAll(scope)].pop() ?? document.body);
  const items: Measure[] = [];
  const wraps: WrapRows[] = [];
  const frames: Frame[] = [];
  const range = document.createRange();
  for (const el of root.querySelectorAll("*")) {
    if (el.closest('[aria-hidden="true"], script, style, svg')) continue;
    // `nav`: the sidebar is the same on every view; measured once, on Home.
    if (scope == null && el.closest("nav")) continue;
    const cs = getComputedStyle(el);
    // A wrapping row: which line each visible child stands on.
    const wrapsHere =
      (cs.display.includes("flex") &&
        cs.flexDirection.startsWith("row") &&
        cs.flexWrap.startsWith("wrap")) ||
      cs.display.includes("grid");
    if (wrapsHere && el.children.length > 1 && shown(el)) {
      const kids = [...el.children].filter(shown);
      if (kids.length > 1) {
        let row = 0;
        // A new line starts where a child stands below and not right of the one
        // before (a tall child would hide the step from a test on tops alone).
        let prev: DOMRect | null = null;
        const rows: number[] = [];
        for (const k of kids) {
          const r = k.getBoundingClientRect();
          if (prev && r.left <= prev.left + 1 && r.top > prev.top + 1) row++;
          prev = r;
          rows.push(row);
        }
        wraps.push({ path: pathOf(el), rows, texts: kids.map((k) => textOf(k).slice(0, 60)) });
      }
    }
    const frame =
      el.matches(
        '.MuiPaper-root, .MuiCard-root, [role="dialog"], [role="toolbar"], [role="tablist"], .MuiTooltip-tooltip',
      ) ||
      ((scrolls(cs.overflowX) || hides(cs.overflowX)) && el.scrollWidth > el.clientWidth + 1);
    if (frame && shown(el)) {
      frames.push({
        path: pathOf(el),
        h: Math.round(el.getBoundingClientRect().height),
        over: cs.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1,
        text: textOf(el).slice(0, 80),
      });
    }
    const texts = [...el.childNodes].filter(
      (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "",
    );
    if (texts.length === 0 || !shown(el)) continue;
    const tops: number[] = [];
    let rect: DOMRect | null = null;
    for (const t of texts) {
      range.selectNodeContents(t);
      for (const r of range.getClientRects()) {
        if (r.width === 0) continue;
        if (!tops.some((y) => Math.abs(y - r.top) < 3)) tops.push(r.top);
        rect = rect
          ? new DOMRect(
              Math.min(rect.left, r.left),
              Math.min(rect.top, r.top),
              Math.max(rect.right, r.right) - Math.min(rect.left, r.left),
              Math.max(rect.bottom, r.bottom) - Math.min(rect.top, r.top),
            )
          : r;
      }
    }
    items.push({
      path: pathOf(el),
      text: textOf(el),
      lines: tops.length,
      clip: clipOf(el, cs, rect),
      box: rowBox(el),
    });
  }
  const doc = document.scrollingElement!;
  return { items, wraps, frames, docOver: doc.scrollWidth > doc.clientWidth + 1 };
}

/** What opens over the page: a dialog, a menu, a popover, a select's list. */
const POPUP =
  '.MuiModal-root:not(.MuiModal-hidden), .MuiAutocomplete-popper, .MuiPopper-root:not(.MuiTooltip-popper)[role="presentation"], .MuiPopper-root[role="dialog"]';
const TOOLTIP = ".MuiTooltip-popper";

async function settle(page: Page, ms = 350) {
  await page.waitForLoadState("networkidle");
  // Menus fade in; a row settles after its first frame.
  await page.waitForTimeout(ms);
}

/** The crawl of one language: every view recorded, its picture taken. */
class Crawl {
  views: View[] = [];
  /** Anchors and openers already tried (by DOM path): a header or a rail
   *  that stands on every tab is tried once. */
  seen = new Set<string>();
  constructor(
    readonly page: Page,
    readonly dir: string,
  ) {}

  async record(id: string, label: string, kind: View["kind"], scope: string | null = null) {
    await settle(this.page, kind === "page" ? 350 : 250);
    const m = await this.page.evaluate(measure, scope);
    this.views.push({ id, label, kind, ...m });
    await this.page.screenshot({ path: join(this.dir, `${id}.png`), scale: "css" });
  }

  async esc(times = 1) {
    for (let i = 0; i < times; i++) {
      await this.page.keyboard.press("Escape");
      await this.page.waitForTimeout(200);
    }
  }

  async popupCount() {
    return this.page.locator(POPUP).count();
  }

  /** Shuts every popup; false when one would not shut. */
  async closeAll(): Promise<boolean> {
    for (let i = 0; i < 4 && (await this.popupCount()) > 0; i++) await this.esc();
    return (await this.popupCount()) === 0;
  }

  /** Marks the candidates under `within` (the last match, else the main
   *  view without the sidebar and the header) with `data-lp=<n>`; each one's
   *  `<DOM path>\t<label>`. */
  async mark(kind: "popup" | "hover" | "expand", within: string | null): Promise<string[]> {
    return this.page.evaluate(
      ([kind, within]) => {
        for (const el of document.querySelectorAll("[data-lp]")) el.removeAttribute("data-lp");
        const root = within == null ? document.body : [...document.querySelectorAll(within)].pop();
        if (!root) return [];
        const sel =
          kind === "popup"
            ? 'button, [role="button"], [role="combobox"], [role="menuitem"]'
            : kind === "hover"
              ? '[data-testid="info-tip"], button[aria-label], [role="button"][aria-label], [title]'
              : '[aria-expanded="false"]';
        // A drop-down arrow (MUI's ArrowDropDown / ExpandMore, plain or rounded).
        const DROP =
          /^(m8\.71 11\.71 2\.59 2|M7 10l5 5 5-5|m7 10 5 5 5-5|M16\.59 8\.59|M15\.88 9\.29)/;
        const out: string[] = [];
        for (const el of root.querySelectorAll(sel)) {
          if (within == null && el.closest('nav, header, [role="presentation"], .MuiModal-root'))
            continue;
          if (el.closest('[aria-hidden="true"]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true")
            continue;
          const text = (el.textContent ?? "").trim();
          const label = el.getAttribute("aria-label") ?? text;
          if (kind === "popup") {
            // Structural only, never the words: both languages must pick
            // the same openers, or the views would not pair.
            const pops =
              el.hasAttribute("aria-haspopup") ||
              el.getAttribute("role") === "combobox" ||
              /(…|\.\.\.)$/.test(label) ||
              el.querySelector(".MuiButton-endIcon") != null ||
              [...el.querySelectorAll("svg path")].some((p) =>
                DROP.test(p.getAttribute("d") ?? ""),
              );
            if (!pops || el.getAttribute("role") === "tab") continue;
          }
          if (kind === "expand" && (el.hasAttribute("aria-haspopup") || el.role === "combobox"))
            continue;
          el.setAttribute("data-lp", String(out.length));
          const path: number[] = [];
          for (let n: Element = el; n !== document.body && n.parentElement; n = n.parentElement)
            path.unshift(Array.prototype.indexOf.call(n.parentElement.children, n));
          out.push(`${path.join(">")}\t${label.replace(/\s+/g, " ").slice(0, 60)}`);
        }
        return out;
      },
      [kind, within] as const,
    );
  }

  /** Opens every expander, accordion and "more" under `within`; how many. */
  async expand(within: string | null): Promise<number> {
    let n = 0;
    for (let round = 0; round < 3; round++) {
      const list = await this.mark("expand", within);
      if (list.length === 0) break;
      for (let k = 0; k < Math.min(list.length, CAP.expand); k++) {
        const el = this.page.locator(`[data-lp="${k}"]`);
        try {
          await el.click({ timeout: 800 });
          n++;
        } catch {
          // Covered or gone: the next one.
        }
        // A click that opened a popup after all: shut it.
        if (within == null && (await this.popupCount()) > 0) await this.closeAll();
      }
    }
    return n;
  }

  /** Hovers every hover anchor under the main view; each plate measured. */
  async hovers(id: string, label: string) {
    const list = await this.mark("hover", null);
    for (let k = 0, tried = 0; k < list.length && tried < CAP.hovers; k++) {
      const vid = `${id}.h${k}`;
      const [path, name] = list[k]!.split("\t");
      if (this.seen.has(`h${path}`)) continue;
      this.seen.add(`h${path}`);
      tried++;
      // A plate left open (or one under the resting pointer) would be
      // measured as this one's: start from none.
      const plates = this.page.locator(TOOLTIP);
      await this.page.mouse.move(this.page.viewportSize()!.width * 0.4, 2);
      await expect
        .poll(() => plates.count(), { timeout: 3000 })
        .toBe(0)
        .catch(() => {});
      try {
        await this.mark("hover", null);
        await this.page.locator(`[data-lp="${k}"]`).hover({ timeout: 800 });
        await plates.first().waitFor({ timeout: 900 });
        if ((await plates.count()) === 1)
          await this.record(vid, `${label} / hover ${name}`, "hover", TOOLTIP);
      } catch {
        // No plate on this one.
      }
    }
    await this.page.mouse.move(this.page.viewportSize()!.width * 0.4, 2);
  }

  /** Clicks every popup opener under `within`; each popup recorded, crawled
   *  one level deeper (its tabs, expanders, selects and its menu's items). */
  async popups(
    id: string,
    label: string,
    restore: () => Promise<void>,
    within: string | null = null,
    depth = 0,
  ) {
    const list = await this.mark("popup", within);
    for (let k = 0, tried = 0; k < list.length && tried < CAP.popups; k++) {
      const vid = `${id}.p${k}`;
      const [path, name] = list[k]!.split("\t");
      // Inside a popup the same opener is a new one each time it opens.
      if (within == null && this.seen.has(`p${path}`)) continue;
      this.seen.add(`p${path}`);
      tried++;
      const before = await this.popupCount();
      const reopen = async () => {
        await restore();
        await this.mark("popup", within);
        await this.page.locator(`[data-lp="${k}"]`).click({ timeout: 1500 });
      };
      try {
        // Each opener from the same start: the last one may have moved on.
        if (k > 0) await restore();
        await this.mark("popup", within);
        await this.page.locator(`[data-lp="${k}"]`).click({ timeout: 1500 });
        await this.page.waitForFunction(
          ([sel, n]) => document.querySelectorAll(sel).length > n,
          [POPUP, before] as const,
          { timeout: 1200 },
        );
      } catch {
        // Opened nothing (or was not there): put the view back.
        if ((await this.popupCount()) > before) await this.closeAll();
        continue;
      }
      const vlabel = `${label} / ${name}`;
      await this.record(vid, vlabel, "popup", POPUP);
      if (depth === 0) await this.inside(vid, vlabel, reopen);
      // Back to the view this started from.
      while ((await this.popupCount()) > before) {
        const n = await this.popupCount();
        await this.esc();
        if ((await this.popupCount()) === n) {
          await this.page.reload();
          await this.page.locator("nav").first().getByRole("button").first().waitFor();
          await restore();
          break;
        }
      }
    }
  }

  /** Inside an open popup: its tabs, its expanders, its own openers and a
   *  menu's items. `reopen` brings this popup back from the bare view. */
  async inside(id: string, label: string, reopen: () => Promise<void>) {
    const scope = POPUP;
    const fresh = async () => {
      await this.closeAll();
      await reopen();
      await this.page.locator(POPUP).first().waitFor({ timeout: 2000 });
    };
    // A menu: each item that opens something.
    const isMenu = await this.page.locator(POPUP).last().locator('[role="menu"]').count();
    if (isMenu) {
      await this.popups(id, label, fresh, scope, 1);
      return;
    }
    const tabs = await this.page.locator(POPUP).last().getByRole("tab").count();
    for (let t = 0; t < tabs; t++) {
      const tab = this.page.locator(POPUP).last().getByRole("tab").nth(t);
      if ((await tab.getAttribute("aria-selected")) === "true") continue;
      try {
        await tab.click({ timeout: 1500 });
        await this.record(`${id}.t${t}`, `${label} / tab ${t}`, "popup", scope);
      } catch {
        // A tab that would not take the click.
      }
    }
    if ((await this.expand(scope)) > 0)
      await this.record(`${id}.x`, `${label} / opened`, "popup", scope);
    await this.popups(id, label, fresh, scope, 1);
  }

  /** One main view (a page or a tab): recorded, its expanders opened and
   *  recorded again, its hovers and its popups. */
  async main(id: string, label: string, restore: () => Promise<void>) {
    await this.record(id, label, "page");
    const opened = async () => {
      await restore();
      await this.expand(null);
    };
    if ((await this.expand(null)) > 0) await this.record(`${id}.x`, `${label} / opened`, "page");
    await this.hovers(id, label);
    await this.popups(id, label, opened);
  }

  /** A sidebar page: its main view, each tab, each tab's own tabs. */
  async sidebarPage(id: string, label: string, goto: () => Promise<void>) {
    if (ONLY && !ONLY.test(id)) return;
    await goto();
    // The page's own tab row: the first visible one, marked again after
    // every trip (a re-render drops the mark; a DOM path moves).
    const OUTER = '[data-lp-tabs="outer"] [role="tab"]';
    const INNER = '[role="tab"]:not([data-lp-tabs="outer"] [role="tab"]):visible';
    // Polled: right after a trip the page may still be swapping in.
    const markOuter = async () => {
      for (let i = 0; i < 15; i++) {
        if (await markOnce()) return true;
        await this.page.waitForTimeout(200);
      }
      return false;
    };
    const markOnce = () =>
      this.page.evaluate(() => {
        for (const el of document.querySelectorAll("[data-lp-tabs]"))
          el.removeAttribute("data-lp-tabs");
        const list = [...document.querySelectorAll('[role="tablist"]')].find(
          (el) =>
            el.getBoundingClientRect().width > 0 &&
            el.querySelectorAll('[role="tab"]').length > 1 &&
            !el.closest("nav, header, .MuiModal-root"),
        );
        list?.setAttribute("data-lp-tabs", "outer");
        return list != null;
      });
    const hasTabs = await markOuter();
    await this.main(id, label, goto);
    if (!hasTabs) return this.pageMenus(id, label, goto);
    await goto();
    await markOuter();
    const n = await this.page.locator(OUTER).count();
    for (let k = 0; k < n; k++) {
      const tid = `${id}.t${k}`;
      const toTab = async () => {
        await goto();
        await markOuter();
        await this.page.locator(OUTER).nth(k).click({ timeout: 3000 });
      };
      try {
        await goto();
        await markOuter();
        const tab = this.page.locator(OUTER).nth(k);
        if (
          !(await tab.isVisible()) ||
          (await tab.getAttribute("aria-disabled")) === "true" ||
          (await tab.isDisabled())
        )
          continue;
        const tabLabel = (await tab.innerText()).trim().replace(/\s+/g, " ");
        await toTab();
        await this.main(tid, `${label} / ${tabLabel}`, toTab);
        // Its own tabs, a row the page does not have on other tabs.
        await toTab();
        const inner = await this.page.locator(INNER).count();
        for (let j = 0; j < inner; j++) {
          const toSub = async () => {
            await toTab();
            await this.page.locator(INNER).nth(j).click({ timeout: 2000 });
          };
          await toTab();
          const subLabel = (await this.page.locator(INNER).nth(j).innerText())
            .trim()
            .replace(/\s+/g, " ");
          await toSub();
          await this.main(`${tid}.${j}`, `${label} / ${tabLabel} / ${subLabel}`, toSub);
        }
      } catch (e) {
        console.log(
          `layout-parity: ${tid} broke off: ${String(e).split("\n").slice(0, 5).join(" | ")}`,
        );
        await this.page.screenshot({ path: join(this.dir, `${tid}-broke.png`), scale: "css" });
        await this.closeAll();
      }
    }
    await this.pageMenus(id, label, goto);
  }

  /** A page's row context menu and saved-filter menu. */
  async pageMenus(id: string, label: string, goto: () => Promise<void>) {
    // A page's first row's context menu (a champion, a team, a piece).
    await this.attempt(`${id}.ctx`, async () => {
      await goto();
      await this.page.getByRole("row").nth(1).click({ button: "right", timeout: 2000 });
      await this.page.getByRole("menu").first().waitFor({ timeout: 2000 });
      await this.record(`${id}.ctx`, `${label} / context menu`, "popup", POPUP);
      await this.closeAll();
    });
    // The filter row's saved-filter menu.
    await this.attempt(`${id}.filter`, async () => {
      await goto();
      await this.page
        .getByRole("button", { name: /^Filter$/ })
        .first()
        .click({ button: "right", timeout: 1500 });
      await this.page.getByRole("menu").first().waitFor({ timeout: 2000 });
      await this.record(`${id}.filter`, `${label} / saved filters`, "popup", POPUP);
      await this.closeAll();
    });
  }

  /** A view that may not open on this build: skipped in both languages alike. */
  async attempt(name: string, fn: () => Promise<void>) {
    if (ONLY && !ONLY.test(name)) return;
    try {
      await fn();
    } catch (e) {
      console.log(
        `layout-parity: ${name} skipped: ${String(e).split("\n").slice(0, 4).join(" | ")}`,
      );
      await this.closeAll();
    }
  }

  navItem(i: number) {
    return this.page.locator("nav").first().getByRole("button").nth(i);
  }

  /** Every page of the sidebar, then the header's menus and About. */
  async walk() {
    const nav = this.page.locator("nav").first().getByRole("button");
    const pages = await nav.count();
    for (let i = 0; i < pages; i++) {
      const item = this.navItem(i);
      const label = (await item.innerText()).trim();
      // The Chat entry opens a window, not a page.
      if ((await item.getAttribute("aria-haspopup")) || /^Chat$/.test(label)) continue;
      const id = `p${String(i).padStart(2, "0")}`;
      try {
        await this.sidebarPage(id, label, async () => {
          await this.closeAll();
          await this.navItem(i).click();
        });
      } catch (e) {
        console.log(`layout-parity: ${id} broke off: ${String(e).split("\n")[0]}`);
        await this.closeAll();
      }
    }
    // The sidebar itself, once.
    await this.attempt("nav", async () => {
      await this.record("nav", "sidebar", "page", "nav");
    });
    // The header: the account menu and every other opener in it.
    await this.attempt("header", async () => {
      await this.popups("header", "header", async () => {}, "header");
    });
    await this.attempt("account", async () => {
      await this.page
        .getByRole("button", { name: DEMO_ACCOUNT_VIEW.name })
        .first()
        .click({ timeout: 3000 });
      await this.page.getByRole("menu").first().waitFor({ timeout: 2000 });
      await this.record("account", "account menu", "popup", POPUP);
      await this.inside("account", "account menu", async () => {
        await this.page
          .getByRole("button", { name: DEMO_ACCOUNT_VIEW.name })
          .first()
          .click({ timeout: 3000 });
      });
      await this.closeAll();
    });
    // About, and its tabs.
    await this.attempt("about", async () => {
      const openAbout = () =>
        this.page
          .getByRole("button", { name: /^(About|Über) Rüstmeister/ })
          .first()
          .click({ timeout: 3000 });
      await openAbout();
      await this.page.getByRole("dialog").waitFor({ timeout: 3000 });
      await this.record("about", "About", "popup", POPUP);
      await this.inside("about", "About", openAbout);
      await this.closeAll();
    });
  }

  /** The Optimizer page alone, under `id` (a team subject, a finished run). */
  async optimizer(id: string, label: string, before?: () => Promise<void>) {
    const nav = this.page
      .locator("nav")
      .first()
      .getByRole("button", { name: "Optimizer", exact: true });
    await this.sidebarPage(id, label, async () => {
      await this.closeAll();
      await nav.click();
      if (before) await before();
    });
  }
}

/** The Battle page with a fight on the board. */
async function battleView(c: Crawl) {
  const goto = async () => {
    await c.closeAll();
    await c.page
      .getByRole("button", { name: /^(Battle|Kampf)$/ })
      .first()
      .click();
    await c.page.getByText("Ally Two").first().waitFor({ timeout: 10_000 });
  };
  await c.sidebarPage("battle", "Battle (fight on the board)", goto);
}

function unit(slot: number, name: string, player: boolean, typeId: number) {
  return {
    slot,
    id: player ? slot + 1 : slot + 11,
    name,
    short_name: name,
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: player ? 0 : 1,
    hp: 10_000,
    damage_taken: 2_000,
    turn_count: 0,
    turn_meter: 0.4,
    stats: { Health: 10_000, Speed: 150 },
    base_stats: {},
    skills: [],
    kit_skill_ids: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

function battleOverrides() {
  const ally = DEMO_TEAM_IDS.slice(0, 2);
  const allies = ["Ally One", "Ally Two"].map((n, i) =>
    unit(i, n, true, DEMO_CHAMPIONS.find((c) => c.id === ally[i])?.hero.id ?? 8250),
  );
  const enemies = ["Enemy One", "Enemy Two"].map((n, i) => unit(i, n, false, 8260 + i * 10));
  const naked = (u: ReturnType<typeof unit>, isAlly: boolean) => ({
    ally: isAlly,
    type_id: u.type_id,
    inventory_hero_id: 0,
    pieces: [],
    masteries: [],
  });
  return {
    battle_state: {
      in_battle: true,
      current_round: 1,
      current_turn: 1,
      active_hero_id: 1,
      active_hero_owner_id: 0,
      setup: {
        random_seed: 1,
        stage_id: 2069001,
        multiplier: 1,
        engine_version: 1,
        warmup_random_count: null,
        builds: [...allies.map((u) => naked(u, true)), ...enemies.map((u) => naked(u, false))],
      },
      teams: [
        { index: 0, is_player: true, units: allies },
        { index: 1, is_player: false, units: enemies },
      ],
    },
    recorder_fights: [{ index: 0, key: "fight-1", started_ms: 1, turns: 1, opponent: "" }],
  };
}

/** One language on one screen: the walk, then the extra boots. */
async function crawlLanguage(browser: Browser, screen: keyof typeof SCREENS, lang: Lang) {
  const dir = join(OUT!, screen, lang);
  mkdirSync(dir, { recursive: true });
  const views: View[] = [];
  const run = async (name: string, boot: Boot, fn: (c: Crawl) => Promise<void>) => {
    // The main boot filters page by page; another boot is one page.
    if (ONLY && name !== "main" && !ONLY.test(name)) return;
    // A browser of its own per boot: an hour-long crawl outlives a renderer.
    const own = await browser.browserType().launch(test.info().project.use.launchOptions);
    const { page } = await open(own, screen, lang, boot);
    const c = new Crawl(page, dir);
    try {
      await fn(c);
    } catch (e) {
      console.log(
        `layout-parity: ${lang} ${name} broke off: ${String(e).split("\n").slice(0, 6).join(" | ")}`,
      );
      await page.screenshot({ path: join(dir, `${name}-broke.png`), scale: "css" }).catch(() => {});
    }
    views.push(...c.views);
    // Kept per boot: a re-run of one boot (`LAYOUT_PARITY_PAGES`) into the
    // same folder replaces only its own views.
    writeFileSync(join(OUT!, `views-${screen}-${lang}-${name}.json`), JSON.stringify(c.views));
    await own.close();
  };
  await run("main", {}, (c) => c.walk());
  // The Optimizer on a TEAM subject.
  await run("optTeam", { store: { ui: { lastTeamId: "demo-cb" } } }, (c) =>
    c.optimizer("optTeam", "Optimizer (team subject)"),
  );
  // The Optimizer with a finished run, so Results has builds.
  await run("optRun", {}, (c) =>
    c.optimizer("optRun", "Optimizer (finished run)", async () => {
      const championId = DEMO_TEAM_IDS[0]!;
      const r = demoRun(championId);
      await emitTauriEvent(c.page, OPTIMIZER_DONE_EVENT, {
        accountId: DEMO_ACCOUNT_ID,
        championId,
        elapsedMs: 41_000,
        outcome: {
          builds: r.builds,
          evaluated: 48_200_000,
          checked: 9_100_000,
          complete: true,
          reduction: [],
        },
        pool: DEFAULT_RESPONSES.optimizer_pool_preview,
        currentDamage: null,
        currentScore: r.currentScore,
      });
    }),
  );
  await run("battle", { extra: battleOverrides() }, battleView);
  return views;
}

// ---- comparing ---------------------------------------------------------------

/** 1 = a cut or a sideways overflow; 2 = a new line break; 3 = a row or a
 *  frame that only grows; 4 = prose that is several lines in English too. */
type Rank = 1 | 2 | 3 | 4;
type Finding = {
  screen: string;
  view: string;
  viewId: string;
  kind: View["kind"];
  path: string;
  en: string;
  de: string;
  key: string | null;
  enLines: number;
  deLines: number;
  why: string[];
  rank: Rank;
  /** The row around it, so a row that grew by its own wrapped text is one finding. */
  box: string | null;
};

// Most literal text first, so "{x}" alone never claims a sentence.
const shownDe: Record<string, string> = {
  ...(deDE as Record<string, string>),
  ...(OVERRIDES ? (JSON.parse(readFileSync(OVERRIDES, "utf8")) as Record<string, string>) : {}),
};
const keyMatchers = Object.entries(shownDe)
  .map(([key, value]) => {
    const parts = value.split(/\{\w+\}/);
    const re = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+?");
    return { key, value, re: new RegExp(`^${re}$`, "s"), literal: parts.join("").length };
  })
  .sort((a, b) => b.literal - a.literal);

/** The German catalog key whose text this is: whole first, then a part of it. */
function keyOf(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  // Every key that can have rendered it: one German text may sit under several.
  const exact = keyMatchers.filter((m) => m.value === t);
  const whole = exact.length
    ? exact
    : // Placeholders may not carry most of the text: "{a}: {b} {c}" claims anything.
      keyMatchers.filter((m) => m.literal >= t.length * 0.3 && m.re.test(t));
  if (whole.length) return whole.map((m) => m.key).join(" | ");
  const part = keyMatchers.find((m) => t.length > 3 && m.value.includes(t));
  return part ? `${part.key} (part)` : null;
}

function compare(screen: string, en: View[], de: View[]): Finding[] {
  const out: Finding[] = [];
  const deById = new Map(de.map((v) => [v.id, v]));
  for (const ev of en) {
    const dv = deById.get(ev.id);
    if (!dv) continue;
    const base = { screen, view: `${ev.id} ${ev.label}`, viewId: ev.id, kind: ev.kind };
    const deByPath = new Map(dv.items.map((m) => [m.path, m]));
    const boxSeen = new Set<string>();
    const textAt = new Map(dv.items.map((m) => [m.path, m.text]));
    for (const e of ev.items) {
      const d = deByPath.get(e.path);
      if (!d) continue;
      const why: string[] = [];
      // A break English has, German may have too: only a NEW break counts.
      if (d.clip && !e.clip) why.push(`clipped (${d.clip})`);
      if (e.lines === 1 && d.lines > 1) why.push("wraps");
      else if (e.lines > 1 && d.lines > e.lines && !d.clip) why.push("more lines");
      if (e.box && d.box && e.box.path === d.box.path && !boxSeen.has(e.box.path)) {
        if (d.box.h > e.box.h + 2) why.push(`row taller ${e.box.h}->${d.box.h}px`);
        if (d.box.over && !e.box.over) why.push("row overflows");
        if (why.some((w) => w.startsWith("row"))) boxSeen.add(e.box.path);
      }
      // A long sentence on one line in English is prose that happened to
      // fit: its second line in German ranks with prose.
      const prose = e.text.length > 90;
      const rank: Rank =
        d.clip && !e.clip
          ? 1
          : why.includes("row overflows")
            ? 1
            : why.includes("wraps") && !prose
              ? 2
              : why.includes("wraps") || why.includes("more lines")
                ? 4
                : 3;
      if (why.length === 0) continue;
      out.push({
        ...base,
        path: e.path,
        en: e.text,
        de: d.text,
        key: keyOf(d.text),
        enLines: e.lines,
        deLines: d.lines,
        why,
        rank,
        box: e.box?.path ?? null,
      });
    }
    // (d) An item of a wrapping row that went down a line only in German.
    const deWraps = new Map(dv.wraps.map((w) => [w.path, w]));
    for (const w of ev.wraps) {
      const d = deWraps.get(w.path);
      if (!d || d.rows.length !== w.rows.length) continue;
      const i = d.rows.findIndex((r, k) => r > w.rows[k]!);
      if (i < 0) continue;
      out.push({
        ...base,
        path: `${w.path}>*:${i}`,
        en: w.texts[i] ?? "",
        de: d.texts[i] ?? "",
        key: keyOf(d.texts[i] ?? "") ?? keyOf(textAt.get(w.path) ?? ""),
        enLines: w.rows[i]! + 1,
        deLines: d.rows[i]! + 1,
        why: [
          `moved to line ${d.rows[i]! + 1} of its row (English: line ${w.rows[i]! + 1}); row has ${Math.max(...d.rows) + 1} lines, English ${Math.max(...w.rows) + 1}`,
        ],
        rank: 2,
        box: w.path,
      });
    }
    // (e) A frame that overflows sideways, or grows, only in German.
    const deFrames = new Map(dv.frames.map((f) => [f.path, f]));
    for (const f of ev.frames) {
      const d = deFrames.get(f.path);
      if (!d) continue;
      if (d.over && !f.over)
        out.push({
          ...base,
          path: f.path,
          en: f.text,
          de: d.text,
          key: null,
          enLines: 0,
          deLines: 0,
          why: ["frame overflows sideways"],
          rank: 1,
          box: f.path,
        });
      else if (d.h > f.h + 2)
        out.push({
          ...base,
          path: f.path,
          en: f.text,
          de: d.text,
          key: null,
          enLines: 0,
          deLines: 0,
          why: [`frame taller ${f.h}->${d.h}px`],
          rank: 3,
          box: f.path,
        });
    }
    if (dv.docOver && !ev.docOver)
      out.push({
        ...base,
        path: "html",
        en: "",
        de: "",
        key: null,
        enLines: 0,
        deLines: 0,
        why: ["window scrolls sideways"],
        rank: 1,
        box: null,
      });
  }
  // A row or frame that grew because something inside it broke is that
  // thing's finding, not one of its own.
  const own = out.filter((f) => f.rank !== 3);
  const inside = (f: Finding) =>
    own.some((o) => o !== f && o.viewId === f.viewId && o.path.startsWith(f.box ?? f.path));
  return out.filter((f) => !(f.rank === 3 && inside(f)));
}

function writeReport(dir: string) {
  const all: Finding[] = readdirSync(dir)
    .filter((f) => /^findings-.+\.json$/.test(f))
    .flatMap((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Finding[])
    .sort((a, b) => a.rank - b.rank);
  writeFileSync(join(dir, "report.json"), JSON.stringify(all, null, 2));
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 90);
  const shots = (f: Finding) =>
    `[EN](${f.screen}/en-US/${f.viewId}.png) [DE](${f.screen}/de-DE/${f.viewId}.png)`;
  const table = (list: Finding[]) => [
    "| rank | screen | view | key | EN | DE | lines EN→DE | why | shots |",
    "|---|---|---|---|---|---|---|---|---|",
    ...list.map(
      (f) =>
        `| ${f.rank} | ${f.screen} | ${cell(f.view)} | ${f.key ?? ""} | ${cell(f.en)} | ${cell(f.de)} | ${f.enLines}→${f.deLines} | ${cell(f.why.join(", "))} | ${shots(f)} |`,
    ),
  ];
  // By key: one line per key (or per German text without one), every view.
  const byKey = new Map<string, Finding[]>();
  for (const f of all) {
    if (f.rank === 3 && !f.key) continue;
    const k = f.key ?? `(no key) ${f.de.slice(0, 60)}`;
    byKey.set(k, [...(byKey.get(k) ?? []), f]);
  }
  const keyLines = [...byKey]
    .map(([k, fs]) => ({ k, fs, rank: Math.min(...fs.map((f) => f.rank)) }))
    .sort((a, b) => a.rank - b.rank || b.fs.length - a.fs.length)
    .map(
      ({ k, fs, rank }) =>
        `- rank ${rank} \`${k}\` ×${fs.length}: ${[...new Set(fs.flatMap((f) => f.why))].slice(0, 3).join("; ")} — ${[...new Set(fs.map((f) => `${f.screen} ${f.viewId}`))].slice(0, 6).join(", ")}`,
    );
  const byView = new Map<string, Finding[]>();
  for (const f of all)
    byView.set(`${f.screen} ${f.view}`, [...(byView.get(`${f.screen} ${f.view}`) ?? []), f]);
  const count = (r: Rank) => all.filter((f) => f.rank === r).length;
  writeFileSync(
    join(dir, "report.md"),
    [
      "# Layout parity: German against English",
      "",
      `${all.length} findings: ${count(1)} rank 1 (cut, sideways overflow), ${count(2)} rank 2 (new break, item moved down), ${count(3)} rank 3 (row or frame grows only), ${count(4)} rank 4 (prose already several lines).`,
      OVERRIDES ? `German overrides applied: \`${OVERRIDES}\`.` : "",
      "",
      "## By key",
      "",
      ...keyLines,
      "",
      "## By view",
      "",
      ...[...byView].flatMap(([v, fs]) => [`### ${v}`, "", ...table(fs), ""]),
    ].join("\n"),
  );
}

// ---- the runs ------------------------------------------------------------------

for (const screen of Object.keys(SCREENS) as (keyof typeof SCREENS)[]) {
  test(`layout parity, screen ${screen}`, async ({ browser }) => {
    test.setTimeout(PLAYWRIGHT_TIMEOUTS.layoutParity);
    // Both languages at once: the same steps on the same DOM pair by id.
    // `LAYOUT_PARITY_REPORT=1`: no crawl, the report rebuilt from the saved views.
    if (!process.env.LAYOUT_PARITY_REPORT)
      await Promise.all(
        (["en-US", "de-DE"] as Lang[]).map((lang) => crawlLanguage(browser, screen, lang)),
      );
    const saved = (lang: Lang) =>
      readdirSync(OUT!)
        .filter((f) => f.startsWith(`views-${screen}-${lang}-`))
        .flatMap((f) => JSON.parse(readFileSync(join(OUT!, f), "utf8")) as View[]);
    const findings = compare(screen, saved("en-US"), saved("de-DE"));
    writeFileSync(join(OUT!, `findings-${screen}.json`), JSON.stringify(findings, null, 2));
    writeReport(OUT!);
  });
}
