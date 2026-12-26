/**
 * A screenshot survey of every page and every tab, at common window sizes and
 * display scalings, on the made-up demo account (`demo-account.ts`) against
 * the mocked backend — the evidence for a responsive-layout review.
 *
 * Opt-in like `readme-shots.spec.ts`: an ordinary `npm run test:e2e` skips
 * it. Run it with `npm run ux:survey` (`scripts/ux-survey.mjs`), which also
 * scores the shots by the layout gates; by hand,
 *   UX_SURVEY=1 UX_OUT=<dir> npx playwright test ux-survey.spec.ts --project=chromium
 * Optional filters: UX_VP=A,C (viewport names), UX_PAGES=teams,farm.
 * It writes `<dir>/shots/<page>__<tabs>__<vp>.png` (plus `.full.png` when the
 * page's scroll area overflows) and `<dir>/metrics/<page>__<vp>.json`.
 * Nothing is asserted: a pixel that moves must never fail a build.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "./fixtures";
import { pageOverflow } from "./settle";
import enUS from "../../src/i18n/catalogs/en-US";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  boot,
  openNav,
  PAGES as ALL_PAGES,
  settle,
  SFC_PAGE,
  visibleTablists,
} from "./survey-pages";

test.skip(process.env.UX_SURVEY !== "1", "UX survey: UX_SURVEY=1");

const OUT = process.env.UX_OUT ?? "test-results/ux-survey";

const VIEWPORTS = [
  { id: "A", w: 2560, h: 1392, dpr: 1 },
  { id: "B", w: 2048, h: 1112, dpr: 1.25 },
  { id: "C", w: 1920, h: 1040, dpr: 1 },
  { id: "D", w: 1536, h: 824, dpr: 1.25 },
  { id: "E", w: 1280, h: 680, dpr: 1.5 },
  { id: "F", w: 1366, h: 700, dpr: 1 },
  { id: "G", w: 976, h: 1040, dpr: 1 },
  { id: "H", w: 768, h: 824, dpr: 1.25 },
  { id: "I", w: 412, h: 860, dpr: 1 },
  // The window's own minimum width: the compact class.
  { id: "P", w: 640, h: 800, dpr: 1.25 },
  // Phones (the phone class): an Android and an iPhone.
  { id: "Q", w: 412, h: 915, dpr: 2.625 },
  { id: "R", w: 390, h: 844, dpr: 3 },
  // A window snapped to half a 4K screen (3840x2160, taskbar below): what is
  // left inside its title bar and borders, at 200% and at 175% scaling.
  { id: "S", w: 958, h: 1002, dpr: 2 },
  { id: "T", w: 1095, h: 1155, dpr: 1.75 },
].filter((v) => !process.env.UX_VP || process.env.UX_VP.split(",").includes(v.id));

const PAGES = ALL_PAGES.filter(
  (p) => !process.env.UX_PAGES || process.env.UX_PAGES.split(",").includes(p.key),
);

/** UX_EXTRA=1: tabs shot once more after the walk, opened by name. */
const EXTRA_TABS: Record<string, string[]> = {
  optimizer: ["Slots & Glyphs", "Scenario"],
  teams: ["Battle plan"],
};

/** Everything a reviewer measures on one screen. Runs in the page. */
function measure() {
  const vw = window.innerWidth;
  const describe = (el: Element) => {
    const cls = (el.getAttribute("class") ?? "")
      .split(/\s+/)
      .find((c) => c && !c.startsWith("css-"));
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${text ? ` "${text}"` : ""}`;
  };
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  // The page's scroll area: the largest auto/scroll box outside the nav rail.
  let main: HTMLElement | null = null;
  let best = 0;
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (el.closest("nav")) continue;
    const s = getComputedStyle(el);
    if (!/auto|scroll/.test(s.overflowY)) continue;
    const a = el.clientWidth * el.clientHeight;
    if (a > best) {
      best = a;
      main = el;
    }
  }
  const doc = document.scrollingElement!;
  const grids = [...document.querySelectorAll<HTMLElement>("body *")]
    .filter((el) => getComputedStyle(el).columnWidth !== "auto" && visible(el))
    .map((el) => {
      const kids = [...el.children].filter(visible);
      const cols = new Map<number, { top: number; bottom: number; cards: string[] }>();
      for (const k of kids) {
        const r = k.getBoundingClientRect();
        const x = Math.round(r.left);
        const c = cols.get(x) ?? { top: r.top, bottom: r.bottom, cards: [] };
        c.top = Math.min(c.top, r.top);
        c.bottom = Math.max(c.bottom, r.bottom);
        const title =
          k.querySelector("h1,h2,h3,h4,h5,h6,[class*='MuiTypography-title'],[class*='CardHeader']")
            ?.textContent ?? k.textContent;
        c.cards.push((title ?? "").replace(/\s+/g, " ").trim().slice(0, 30));
        cols.set(x, c);
      }
      const ordered = [...cols.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
      const heights = ordered.map((c) => Math.round(c.bottom - c.top));
      const r = el.getBoundingClientRect();
      return {
        width: Math.round(r.width),
        columns: ordered.length,
        cards: kids.length,
        columnHeights: heights,
        imbalance: heights.length ? Math.max(...heights) - Math.min(...heights) : 0,
        order: ordered.map((c) => c.cards),
      };
    });
  // Elements past the window's right edge that nothing clips: the first
  // offender in each chain, not its children.
  const clips = (el: Element) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowX !== "visible" && p.getBoundingClientRect().right <= vw + 1)
        return true;
    }
    return false;
  };
  const pastRight: string[] = [];
  for (const el of document.querySelectorAll("body *")) {
    if (pastRight.length >= 15) break;
    const r = el.getBoundingClientRect();
    if (r.right <= vw + 1 || !visible(el)) continue;
    const pr = el.parentElement?.getBoundingClientRect();
    if (pr && pr.right > vw + 1) continue;
    if (clips(el)) continue;
    pastRight.push(`${describe(el)} right=${Math.round(r.right)}`);
  }
  // Text cut short: an ellipsis or a hidden overflow that holds more text.
  const clipped: string[] = [];
  let clippedCount = 0;
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (!visible(el) || el.closest("nav")) continue;
    const s = getComputedStyle(el);
    const hidesX = s.textOverflow === "ellipsis" || s.overflowX === "hidden";
    const hidesY = s.overflowY === "hidden" && s.webkitLineClamp !== "none";
    if (!hidesX && !hidesY) continue;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    if (!hasText) continue;
    if (el.scrollWidth > el.clientWidth + 1 || (hidesY && el.scrollHeight > el.clientHeight + 1)) {
      clippedCount++;
      if (clipped.length < 15) clipped.push(describe(el));
    }
  }
  // OVERLAPS: every pair of visible controls or texts whose boxes cross,
  // neither inside the other; a control cut by a box that does not scroll;
  // text cut without an ellipsis. A net for the eye, not a proof.
  const vh = window.innerHeight;
  type R = { l: number; t: number; r: number; b: number };
  const clipOf = (el: Element): R | null => {
    // The part of the element left visible by every clipping box around it.
    const box = el.getBoundingClientRect();
    let v: R = { l: box.left, t: box.top, r: box.right, b: box.bottom };
    v = { l: Math.max(v.l, 0), t: Math.max(v.t, 0), r: Math.min(v.r, vw), b: Math.min(v.b, vh) };
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.position === "fixed") break;
      const cx = s.overflowX !== "visible";
      const cy = s.overflowY !== "visible";
      if (!cx && !cy) continue;
      const pr = p.getBoundingClientRect();
      if (cx) v = { ...v, l: Math.max(v.l, pr.left), r: Math.min(v.r, pr.right) };
      if (cy) v = { ...v, t: Math.max(v.t, pr.top), b: Math.min(v.b, pr.bottom) };
    }
    return v.r - v.l > 1 && v.b - v.t > 1 ? v : null;
  };
  // `drawn`: what the eye sees — a mark hidden from a screen reader
  // (`aria-hidden`, a list's step number) still fills its row.
  const hiddenByStyle = (el: Element, drawn = false) => {
    for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.visibility === "hidden" || s.opacity === "0") return true;
      if (drawn) continue;
      if (p.getAttribute("aria-hidden") === "true" || p.hasAttribute("inert")) return true;
    }
    return false;
  };
  const ownText = (el: Element) =>
    [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
  const SEL =
    "button, a, input, select, textarea, [role=tab], [role=button], [role=switch], [role=combobox], label, .MuiChip-root, .MuiTypography-root";
  // A sticky or fixed bar (a header the page scrolls under) hides what is
  // under it: only the part left out from under every bar is on screen.
  const bars = [...document.querySelectorAll("body *")].filter((el) => {
    const pos = getComputedStyle(el).position;
    if (pos !== "sticky" && pos !== "fixed") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !el.closest('[role="tooltip"]');
  });
  const outFromBars = (el: Element, v: R): R | null => {
    let out = { ...v };
    for (const bar of bars) {
      if (bar.contains(el) || el.contains(bar)) continue;
      const r = bar.getBoundingClientRect();
      if (r.right <= out.l || r.left >= out.r || r.bottom <= out.t || r.top >= out.b) continue;
      if (r.top <= out.t) out = { ...out, t: Math.max(out.t, r.bottom) };
      else if (r.bottom >= out.b) out = { ...out, b: Math.min(out.b, r.top) };
    }
    return out.b - out.t > 1 ? out : null;
  };
  // A badge on a picture (a skill's cooldown, a tier numeral): drawn over
  // it on purpose, inside one small tile.
  const badgeOnTile = (a: Element, b: Element) => {
    let common: Element | null = a.parentElement;
    while (common && !common.contains(b)) common = common.parentElement;
    if (!common) return false;
    const r = common.getBoundingClientRect();
    if (r.width > 96 || r.height > 96) return false;
    const absolute = (e: Element) => {
      for (let p: Element | null = e; p && p !== common; p = p.parentElement)
        if (getComputedStyle(p).position === "absolute") return true;
      return false;
    };
    return absolute(a) || absolute(b);
  };
  const items: { el: Element; v: R }[] = [];
  for (const el of document.querySelectorAll(SEL)) {
    if (el.closest('[role="tooltip"]')) continue;
    if (el.matches(".MuiTypography-root") && !ownText(el)) continue;
    if (el.matches("label") && !(el.textContent ?? "").trim()) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || hiddenByStyle(el)) continue;
    const seen = clipOf(el);
    const v = seen && outFromBars(el, seen);
    if (v) items.push({ el, v });
  }
  const overlaps: string[] = [];
  // A form control's own parts (its floating label, its input) share a box.
  const sameField = (a: Element, b: Element) => {
    const f = a.closest(".MuiFormControl-root, .MuiInputBase-root");
    return f != null && f.contains(b);
  };
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      const w = Math.min(a.v.r, b.v.r) - Math.max(a.v.l, b.v.l);
      const h = Math.min(a.v.b, b.v.b) - Math.max(a.v.t, b.v.t);
      if (w <= 2 || h <= 2) continue;
      if (a.el.contains(b.el) || b.el.contains(a.el) || sameField(a.el, b.el)) continue;
      if (badgeOnTile(a.el, b.el)) continue;
      overlaps.push(
        `overlap: ${describe(a.el)} × ${describe(b.el)} (${Math.round(w)}×${Math.round(h)})`,
      );
    }
  // A control partly outside its clipping box, where that box cannot scroll.
  for (const { el } of items) {
    if (
      !el.matches(
        "button, a, input, select, textarea, [role=tab], [role=button], [role=switch], [role=combobox], .MuiChip-root",
      )
    )
      continue;
    const r = el.getBoundingClientRect();
    let cutBy: string | null = null;
    let clipped = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.position === "fixed") break;
      const pr = p.getBoundingClientRect();
      const outX = r.left < pr.left - 2 || r.right > pr.right + 2;
      const outY = r.top < pr.top - 2 || r.bottom > pr.bottom + 2;
      const scrollsX = /auto|scroll/.test(s.overflowX) && p.scrollWidth > p.clientWidth;
      const scrollsY = /auto|scroll/.test(s.overflowY) && p.scrollHeight > p.clientHeight;
      if (outX && s.overflowX !== "visible") {
        clipped = true;
        if (!scrollsX) cutBy = `x by ${describe(p).slice(0, 30)}`;
        break;
      }
      if (outY && s.overflowY !== "visible") {
        clipped = true;
        if (!scrollsY) cutBy = `y by ${describe(p).slice(0, 30)}`;
        break;
      }
    }
    if (!clipped && (r.right > vw + 2 || r.left < -2)) cutBy = "x by the window";
    if (cutBy) overlaps.push(`cut control: ${describe(el)} (${cutBy})`);
  }
  // Text cut without an ellipsis (an ellipsed one unrolls on hover by rule).
  for (const { el } of items) {
    if (!ownText(el)) continue;
    const s = getComputedStyle(el);
    if (s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none") continue;
    if (s.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1)
      overlaps.push(`hard-cut text: ${describe(el)}`);
  }
  // Boxes that scroll sideways (a table's own scroller among them).
  const sideScroll: string[] = [];
  // A wide table scrolls sideways in its own box with its first column
  // pinned (`docs/ui-rules.md`): such a box is no finding.
  const pinnedTable = (el: Element) => {
    for (const c of el.querySelectorAll("*")) {
      const cs = getComputedStyle(c);
      if (cs.position === "sticky" && cs.left !== "auto") return true;
    }
    return false;
  };
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    const s = getComputedStyle(el);
    if (!/auto|scroll/.test(s.overflowX) || el.scrollWidth <= el.clientWidth + 2) continue;
    if (pinnedTable(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || el.closest('[role="tooltip"]')) continue;
    sideScroll.push(`${describe(el).slice(0, 60)} +${el.scrollWidth - el.clientWidth}`);
  }
  // The phone class: every control's touch target (its box, or the hit
  // area its ::before draws) at least 44 px each way.
  const smallTargets: string[] = [];
  if (document.documentElement.hasAttribute("data-touch"))
    for (const { el } of items) {
      if (
        !el.matches(
          "button, a, input, select, [role=tab], [role=button], [role=switch], [role=combobox], .MuiButtonBase-root",
        )
      )
        continue;
      const r = el.getBoundingClientRect();
      const b = getComputedStyle(el, "::before");
      const bw = b.content !== "none" ? parseFloat(b.width) || 0 : 0;
      const bh = b.content !== "none" ? parseFloat(b.height) || 0 : 0;
      let w = Math.max(r.width, bw);
      let h = Math.max(r.height, bh);
      // A slider's input: the target is its thumb's.
      const thumb = el.closest(".MuiSlider-thumb");
      if (thumb) {
        const ta = getComputedStyle(thumb, "::after");
        w = Math.max(w, parseFloat(ta.width) || 0);
        h = Math.max(h, parseFloat(ta.height) || 0);
      }
      // A native input's target is its field's frame.
      const field = el.closest(".MuiInputBase-root");
      if (field) {
        const f = field.getBoundingClientRect();
        const fb = getComputedStyle(field, "::before");
        const on = fb.content !== "none";
        w = Math.max(w, f.width, on ? parseFloat(fb.width) || 0 : 0);
        h = Math.max(h, f.height, on ? parseFloat(fb.height) || 0 : 0);
      }
      if (w < 43.5 || h < 43.5)
        smallTargets.push(`${describe(el)} ${Math.round(w)}×${Math.round(h)}`);
    }
  // A tap at a control's centre must reach it: a neighbour's hit area laid
  // over it steals the tap. Counted with the overlaps.
  if (document.documentElement.hasAttribute("data-touch"))
    for (const { el } of items) {
      if (!el.matches("button, a, [role=tab], [role=button], .MuiButtonBase-root")) continue;
      const r = el.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      if (x < 0 || y < 0 || x >= vw || y >= window.innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || el.contains(hit) || hit.contains(el)) continue;
      // Behind a sticky bar, a sheet or a menu: not this check's business.
      const cover = hit.closest(".MuiDrawer-root, .MuiPopover-root, .MuiModal-root, header, nav");
      if (cover || hit.closest("[style*=sticky]")) continue;
      // A pinned box's own buttons (a run bar pinned to a phone's foot) cover
      // what scrolls under them by design.
      let pinned = false;
      for (let p: Element | null = hit; p && !pinned; p = p.parentElement)
        pinned = /sticky|fixed/.test(getComputedStyle(p).position);
      if (pinned) continue;
      if (
        !hit.matches(
          "button, a, [role=tab], [role=button], .MuiButtonBase-root, .MuiButtonBase-root *, [role=button] *",
        )
      )
        continue;
      overlaps.push(`tap stolen: ${describe(el)} by ${describe(hit)}`);
    }
  // ---- THE GATE (the responsive round's acceptance criteria) ----
  const reactProps = (el: Element): Record<string, unknown> | null => {
    const k = Object.keys(el).find((x) => x.startsWith("__reactProps$"));
    return k ? ((el as unknown as Record<string, Record<string, unknown>>)[k] ?? null) : null;
  };
  // A hover anchor: MUI's Tooltip hands its child these listeners.
  const isHoverAnchor = (el: Element) => {
    // (A slider's thumb listens the same way for its own value label.)
    if (el.matches(".MuiSlider-thumb")) return false;
    const p = reactProps(el);
    return p != null && typeof p.onMouseOver === "function" && typeof p.onMouseLeave === "function";
  };
  const hoverAround = (el: Element) => {
    for (let p: Element | null = el, i = 0; p && i < 6; p = p.parentElement, i++)
      if (isHoverAnchor(p)) return true;
    return false;
  };
  const inOverlay = (el: Element) =>
    el.closest('[role="tooltip"], .MuiPopover-root, .MuiMenu-root, .MuiModal-root') != null;
  const shown = (el: Element) => visible(el) && !hiddenByStyle(el) && !inOverlay(el);
  // B. Sideways: a box that scrolls sideways (the page's own included), or
  // one that hides a control or text past its edge.
  const sideways: string[] = [...sideScroll];
  if (doc.scrollWidth - doc.clientWidth > 1)
    sideways.push(`page +${doc.scrollWidth - doc.clientWidth}`);
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    const s = getComputedStyle(el);
    if (!/hidden|clip/.test(s.overflowX) || s.textOverflow === "ellipsis") continue;
    if (el.scrollWidth <= el.clientWidth + 1 || !shown(el)) continue;
    const r = el.getBoundingClientRect();
    const cut = [...el.querySelectorAll(SEL)].find((d) => {
      const dr = d.getBoundingClientRect();
      if (dr.width <= 0 || dr.height <= 0 || dr.right <= r.right + 1) return false;
      // An ellipsed text is cut on purpose (C counts it); its parent hides it.
      const ds = getComputedStyle(d);
      if (ds.textOverflow === "ellipsis" || ds.webkitLineClamp !== "none") return false;
      return !hiddenByStyle(d) && !(d.matches(".MuiTypography-root") && !ownText(d));
    });
    if (cut)
      sideways.push(`clipped ${describe(el).slice(0, 40)} cuts ${describe(cut).slice(0, 40)}`);
  }
  // C. Cut text with no hover that unrolls it.
  const cutNoHover: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (!shown(el) || el.closest("nav")) continue;
    const s = getComputedStyle(el);
    const ell = s.textOverflow === "ellipsis";
    const clamp = s.webkitLineClamp !== "none" && s.overflowY === "hidden";
    const hides = ell || clamp || s.overflowX === "hidden";
    if (!hides || !(ownText(el) || (ell && (el.textContent ?? "").trim()))) continue;
    const box = el.getBoundingClientRect();
    // Out of sight on purpose, read out only (`SCREEN_READER_ONLY`).
    if (box.width <= 1 && box.height <= 1) continue;
    const boxCut =
      el.scrollWidth > el.clientWidth + 1 || (clamp && el.scrollHeight > el.clientHeight + 1);
    // The box overflows — by its WORDS (a badge drawn past it is no text).
    let cut = false;
    if (boxCut) {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n && !cut; n = walk.nextNode()) {
        if (!n.textContent!.trim() || n.parentElement?.closest("[aria-hidden=true]")) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const q of range.getClientRects())
          if (q.right > box.right + 1 || q.bottom > box.bottom + 1) cut = true;
      }
      // An ellipsis draws the words cut at the edge, inside the box.
      if (!cut && ell && el.scrollWidth > el.clientWidth + 1) cut = true;
    }
    if (cut && !hoverAround(el)) cutNoHover.push(describe(el));
  }
  // A short label (three words at most) broken over two lines: "Rank" over
  // "1" reads as two things.
  // Exempt: a field row's label, which is DESIGNED to take two lines before
  // it ellipses (`FieldRow`, the `-webkit-line-clamp: 2` box) — a floor
  // under its track wrapped the controls beside it instead.
  const clampedLabels: string[] = [];
  {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const text = n.textContent!.trim();
      const host = n.parentElement;
      if (!text || text.split(/\s+/).length > 3 || text.length > 30 || !host) continue;
      if (host.closest("nav, [aria-hidden=true]") || !shown(host)) continue;
      // A label is its box's whole text; words inside running text wrap as
      // the sentence does.
      if ((host.textContent ?? "").trim() !== text) continue;
      if (getComputedStyle(host).display === "inline") continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const tops = new Set(
        [...range.getClientRects()].filter((q) => q.width > 0.5).map((q) => Math.round(q.top)),
      );
      if (tops.size < 2) continue;
      if (getComputedStyle(host).webkitLineClamp === "2")
        clampedLabels.push(`two-line field label "${text}"`);
      else cutNoHover.push(`wrapped "${text}" in ${describe(host).slice(0, 40)}`);
    }
  }
  // E. Hover-only words with no tap path (phone class): a hover anchor the
  // tap mechanism (`data-tap-hover`) does not reach, or a native title.
  const touch = document.documentElement.hasAttribute("data-touch");
  const hoverNoTap: string[] = [];
  if (touch)
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      if (!shown(el)) continue;
      if (isHoverAnchor(el) && !el.hasAttribute("data-tap-hover")) hoverNoTap.push(describe(el));
      // MUI writes a closed plate's string as `title` (describeChild) on
      // the anchor itself — reached by the same tap.
      // A frame's title names it for a reader; it is no hover.
      else if (
        el.hasAttribute("title") &&
        !el.closest("svg") &&
        el.tagName !== "IFRAME" &&
        !el.hasAttribute("data-tap-hover")
      )
        hoverNoTap.push(`title ${describe(el)}`);
    }
  const stolen = overlaps.filter((o) => o.startsWith("tap stolen"));
  const overlapsOnly = overlaps.filter(
    (o) => !o.startsWith("tap stolen") && !o.startsWith("hard-cut"),
  );
  // F. The Battle board's first ally card, and the lanes of every board band.
  const ally = [...document.querySelectorAll(".MuiTypography-root")].find(
    (e) => e.textContent === "Your team" && visible(e),
  );
  const allyTop = ally?.nextElementSibling
    ? Math.round(ally.nextElementSibling.getBoundingClientRect().top)
    : null;
  const laneHoles: string[] = [];
  const laneHole = (band: Element, bottoms: number[], single: { lane: number; h: number }[]) => {
    const hole = Math.max(...bottoms) - Math.min(...bottoms);
    // A hole no card can close: each card of the long lane is taller than
    // the hole, so moving it over leaves a bigger one (three cards of a
    // height on two lanes).
    const tall = bottoms.indexOf(Math.max(...bottoms));
    const movable = single.some((c) => c.lane === tall && c.h < hole);
    if (hole > 200 && movable)
      laneHoles.push(`band ${describe(band).slice(0, 40)}: hole ${Math.round(hole)}`);
  };
  const bands = new Set(
    [...document.querySelectorAll("[data-board-card]")].map((c) => c.parentElement!),
  );
  for (const band of bands) {
    if (!visible(band)) continue;
    const cols = getComputedStyle(band).gridTemplateColumns.split(" ").filter(Boolean).length;
    if (cols < 2) continue;
    const br = band.getBoundingClientRect();
    const bottoms = Array.from({ length: cols }, () => br.top);
    const lw = br.width / cols;
    const single: { lane: number; h: number }[] = [];
    for (const c of band.querySelectorAll(":scope > [data-board-card]")) {
      const r = c.getBoundingClientRect();
      if (r.height <= 0) continue;
      const a = Math.round((r.left - br.left) / lw);
      const span = Math.max(1, Math.round(r.width / lw));
      if (span === 1) single.push({ lane: a, h: r.height });
      for (let i = a; i < Math.min(cols, a + span); i++)
        bottoms[i] = Math.max(bottoms[i]!, r.bottom);
    }
    laneHole(band, bottoms, single);
  }
  // A board in columns (`ScrollColumn`): each lane is a box of its own, its
  // cards at their whole height whether the lane or a lone card scrolls them.
  for (const band of document.querySelectorAll<HTMLElement>("[data-board-lanes]")) {
    if (!visible(band)) continue;
    const lanes = [...band.children];
    if (lanes.length < 2) continue;
    const single: { lane: number; h: number }[] = [];
    const bottoms = lanes.map((lane, l) => {
      const gap = parseFloat(getComputedStyle(lane).rowGap) || 0;
      let h = 0;
      for (const c of lane.querySelectorAll(":scope > [data-board-card]")) {
        const body = c.querySelector("[data-lone-body]");
        const ch =
          c.getBoundingClientRect().height + (body ? body.scrollHeight - body.clientHeight : 0);
        if (ch <= 0) continue;
        single.push({ lane: l, h: ch });
        h += (h ? gap : 0) + ch;
      }
      return h;
    });
    laneHole(band, bottoms, single);
  }
  for (const g of grids)
    if (g.columns > 1 && g.imbalance > 200) laneHoles.push(`columns hole ${g.imbalance}`);
  // G. A toolbar (a wrapping row of three or more controls) on more than two lines.
  const toolbarWraps: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    const s = getComputedStyle(el);
    if (!/flex/.test(s.display) || s.flexWrap !== "wrap" || s.flexDirection !== "row") continue;
    if (!shown(el)) continue;
    const kids = [...el.children].filter(visible);
    // A verb: a button, a field, a select — not an option (toggle, check, chip).
    const VERB = ".MuiButton-root:not(.MuiToggleButton-root), .MuiIconButton-root";
    const OPTION =
      ".MuiToggleButton-root, .MuiCheckbox-root, .MuiSwitch-root, .MuiChip-root, .MuiRadio-root";
    // A child half the row wide or wider is a block of its own (a rail, a
    // panel), not a control the toolbar holds.
    const rowW = el.getBoundingClientRect().width;
    const verbs = kids.filter(
      (k) =>
        k.getBoundingClientRect().width < rowW / 2 &&
        (k.matches(VERB) || k.querySelector(VERB)) &&
        !(k.matches(OPTION) || k.querySelector(OPTION)),
    );
    if (verbs.length < 3 || verbs.length * 2 < kids.length) continue;
    const tops: number[] = [];
    for (const k of kids) {
      const t = k.getBoundingClientRect().top;
      if (!tops.some((x) => Math.abs(x - t) < 6)) tops.push(t);
    }
    if (tops.length > 2) toolbarWraps.push(`${describe(el).slice(0, 50)} ${tops.length} lines`);
  }
  // I. Misplaced: a control or short text left of which a wide stretch is
  // empty, or a lone child centred in a box over twice its width.
  const misplaced: string[] = [];
  const exempt: string[] = [...clampedLabels];
  const INTER =
    "button, a, input, select, [role=tab], [role=button], [role=switch], [role=combobox], .MuiChip-root, .MuiInputBase-root";
  // What fills a row: words, controls, pictures — and drawn shapes (a bar,
  // a swatch): a small box with a fill of its own.
  const filled = (e: Element) => {
    const s = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    const fill = s.backgroundColor !== "rgba(0, 0, 0, 0)" || s.backgroundImage !== "none";
    return fill && r.height <= 40 && r.width >= 8 && e.children.length <= 2;
  };
  const content = [
    ...document.querySelectorAll(`${SEL}, img, svg, [role=progressbar]`),
    ...[...document.querySelectorAll("div, span")].filter(filled),
  ].filter((e) => !e.closest("svg *") && shown(e));
  const cands = items
    .map((x) => x.el)
    .filter((el) => {
      if (inOverlay(el) || el.closest("nav, td, th, header, .MuiTabs-root, [role=dialog]"))
        return false;
      const host = el.parentElement?.closest(INTER);
      if (host) return false;
      // A label inside a drawn shape (a bar's segment) sits where the shape is.
      for (let p = el.parentElement, i = 0; p && i < 3; p = p.parentElement, i++)
        if (
          getComputedStyle(p).backgroundColor !== "rgba(0, 0, 0, 0)" &&
          p.getBoundingClientRect().height <= 40
        )
          return false;
      if (el.matches(INTER)) return true;
      const tx = (el.textContent ?? "").trim();
      return el.matches(".MuiTypography-root") && tx.length > 0 && tx.length <= 30;
    });
  for (const el of cands) {
    const r = el.getBoundingClientRect();
    // A table's cells line up by column, on purpose (a grid of three
    // tracks or more, or a table).
    const sheet = (() => {
      for (let p = el.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
        const s = getComputedStyle(p);
        if (s.display.includes("grid") && s.gridTemplateColumns.split(" ").length >= 3) return true;
        if (p.matches("[role=table], [role=grid], [role=row], table")) return true;
      }
      return false;
    })();
    if (sheet) continue;
    // The row it sits in: the first box around it with room to spare, or the
    // frame it sits in (a card, a field) — whichever comes first.
    const framed = (p: Element) => {
      const s = getComputedStyle(p);
      return parseFloat(s.borderLeftWidth) > 0 || s.overflowX !== "visible";
    };
    let box: HTMLElement | null = el.parentElement;
    while (
      box &&
      box !== document.body &&
      !framed(box) &&
      box.getBoundingClientRect().width < r.width + 40
    )
      box = box.parentElement;
    if (!box || box === document.body) continue;
    const br = box.getBoundingClientRect();
    const bs = getComputedStyle(box);
    const innerL = br.left + parseFloat(bs.paddingLeft) + parseFloat(bs.borderLeftWidth);
    const innerR = br.right - parseFloat(bs.paddingRight) - parseFloat(bs.borderRightWidth);
    // A label over its value is one item: its row is the pair's whole height.
    const pair = el.parentElement;
    const ps = pair && getComputedStyle(pair);
    const unit =
      pair &&
      ps &&
      ((ps.flexDirection === "column" && /flex/.test(ps.display)) || ps.display === "block") &&
      pair.getBoundingClientRect().width < r.width + 40
        ? pair.getBoundingClientRect()
        : r;
    const sameRow = (o: Element) => {
      const q = o.getBoundingClientRect();
      const h = Math.min(q.bottom, unit.bottom) - Math.max(q.top, unit.top);
      return h > 0.5 * Math.min(q.height, unit.height);
    };
    let leftEdge = innerL;
    const right: DOMRect[] = [];
    for (const o of content) {
      if (o === el || o.contains(el) || el.contains(o) || !box.contains(o) || !sameRow(o)) continue;
      const q = o.getBoundingClientRect();
      if (q.width <= 0) continue;
      if (q.right <= r.left + 2) leftEdge = Math.max(leftEdge, q.right);
      if (q.left >= r.right - 2) right.push(q);
    }
    const gap = r.left - leftEdge;
    if (gap > Math.max(120, 0.25 * br.width)) {
      // The group it opens, run to its right with no wide gap: does it end at
      // the row's end? Then it is the row's end group (a toolbar's verbs, a
      // header's status) — exempt when it holds a control or a badge.
      let end = r.right;
      for (const q of right.sort((a, b) => a.left - b.left)) {
        if (q.left - end > 48) break;
        end = Math.max(end, q.right);
      }
      const badge = (e: Element) => {
        for (let p: Element | null = e, i = 0; p && i < 3; p = p.parentElement, i++) {
          const s = getComputedStyle(p);
          if (parseFloat(s.borderTopWidth) > 0 && p.getBoundingClientRect().height <= 40)
            return true;
        }
        return false;
      };
      const line = `${describe(el).slice(0, 50)} gap ${Math.round(gap)} in ${Math.round(br.width)}`;
      // A card's header end (`Card`'s badge slot) is that end by design.
      // So is a count a page puts at its row's end on purpose
      // (`FilterBar`'s `summaryEnd`, the Routine day list).
      const headerEnd = el.closest("[data-card-badge], [data-end-aligned]") != null;
      if (end >= innerR - 12 && (el.matches(INTER) || badge(el) || headerEnd)) exempt.push(line);
      else misplaced.push(line);
      continue;
    }
    // A lone child centred in a box over twice its width. Words beside it
    // are company: a name with its level after it is no lone child.
    const lone = (p: Element) =>
      [...p.children].filter(visible).length === 1 &&
      ![...p.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "");
    let up = el.parentElement;
    while (
      up &&
      up !== document.body &&
      lone(up) &&
      up.getBoundingClientRect().width <= 2 * r.width
    )
      up = up.parentElement;
    if (!up || up === document.body || !lone(up)) continue;
    const ur = up.getBoundingClientRect();
    if (ur.width < 120 || ur.width <= 2 * r.width) continue;
    // A label inside a drawn shape (a bar's segment) is centred on purpose.
    if (
      filled(up) ||
      (getComputedStyle(up).backgroundColor !== "rgba(0, 0, 0, 0)" && ur.height <= 40)
    )
      continue;
    if (Math.abs((r.left + r.right) / 2 - (ur.left + ur.right) / 2) < 6)
      misplaced.push(`centred ${describe(el).slice(0, 50)} in ${Math.round(ur.width)}`);
  }
  // I, by eye's three classes: a blank band inside a card, a column whose
  // header stands away from what it holds (or holds only "no value"), and a
  // table that pages its columns while its shown ones waste the room.
  /** What a box shows, as rects: its words (text ranges) and its pictures,
   *  controls and drawn shapes, each cut to what is visible. */
  const MEDIA = "img, svg, canvas, video, iframe, input, textarea, select, [role=progressbar]";
  const shownRects = (root: Element) => {
    const out: R[] = [];
    const keep = (q: DOMRect, el: Element) => {
      const v = clipOf(el);
      if (!v) return;
      const l = Math.max(q.left, v.l);
      const r = Math.min(q.right, v.r);
      const t = Math.max(q.top, v.t);
      const b = Math.min(q.bottom, v.b);
      if (r - l > 0.5 && b - t > 0.5) out.push({ l, t, r, b });
    };
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const host = n.parentElement;
      if (!n.textContent!.trim() || !host || !visible(host) || hiddenByStyle(host, true)) continue;
      if (getComputedStyle(host).display === "none") continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const q of range.getClientRects()) keep(q, host);
    }
    for (const el of root.querySelectorAll(MEDIA)) {
      if (el.closest("svg") !== el && el.closest("svg")) continue;
      if (!visible(el) || hiddenByStyle(el, true)) continue;
      keep(el.getBoundingClientRect(), el);
    }
    for (const el of content)
      if (root.contains(el) && filled(el) && !el.matches(MEDIA))
        keep(el.getBoundingClientRect(), el);
    // A drawn frame (a tile, a chip, a group's outline) shows itself.
    for (const el of root.querySelectorAll<HTMLElement>("*")) {
      const r = el.getBoundingClientRect();
      if (r.height <= 0 || r.height >= 80 || !visible(el) || hiddenByStyle(el, true)) continue;
      const st = getComputedStyle(el);
      if (parseFloat(st.borderTopWidth) > 0 && parseFloat(st.borderLeftWidth) > 0) keep(r, el);
    }
    return out;
  };
  // A card: a framed box (a border all round, rounded) of some size.
  const BAND = 48;
  const cards = [...document.querySelectorAll<HTMLElement>("body *")].filter((el) => {
    if (el.closest("nav, header, table") || inOverlay(el) || !shown(el)) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (
      parseFloat(s.borderTopWidth) > 0 &&
      parseFloat(s.borderBottomWidth) > 0 &&
      parseFloat(s.borderLeftWidth) > 0 &&
      parseFloat(s.borderTopLeftRadius) > 0 &&
      r.height >= 80 &&
      r.width >= 150
    );
  });
  // A ruled row with nothing in it: a line drawn over a blank band.
  const rowsSeen = new Set<Element>();
  for (const card of cards)
    for (const row of card.querySelectorAll<HTMLElement>("*")) {
      const st = getComputedStyle(row);
      const r = row.getBoundingClientRect();
      if (parseFloat(st.borderTopWidth) <= 0 || parseFloat(st.borderLeftWidth) > 0) continue;
      if (r.height < 16 || r.width < 0.5 * card.getBoundingClientRect().width || !shown(row))
        continue;
      // Only a row wholly on screen: off it, its words are cut away too.
      const seen = clipOf(row);
      if (!seen || seen.b - seen.t < r.height - 1) continue;
      if (rowsSeen.has(row) || row.closest("table") || shownRects(row).length > 0) continue;
      rowsSeen.add(row);
      misplaced.push(
        `empty row ${Math.round(r.height)}px at y=${Math.round(r.top)} in card ${describe(card).slice(0, 40)}`,
      );
    }
  const bandsSeen: { t: number; b: number }[] = [];
  // Innermost first: a band inside a nested card is that card's.
  for (const card of cards.sort((a, b) => Number(a.contains(b)) - Number(b.contains(a)))) {
    const ys = shownRects(card)
      .map((q) => [q.t, q.b] as const)
      .sort((a, b) => a[0] - b[0]);
    let end = -Infinity;
    for (const [t, b] of ys) {
      if (end > -Infinity && t - end > BAND && !bandsSeen.some((x) => x.t < t && x.b > end)) {
        bandsSeen.push({ t: end, b: t });
        misplaced.push(
          `band ${Math.round(t - end)}px at y=${Math.round(end)} in card ${describe(card).slice(0, 40)}`,
        );
      }
      end = Math.max(end, b);
    }
  }
  const NO_VALUE_TEXT = /^[·—–-]?$/;
  for (const table of document.querySelectorAll<HTMLTableElement>("table")) {
    if (!shown(table) || !table.tHead) continue;
    const head = table.tHead.rows[table.tHead.rows.length - 1];
    if (!head) continue;
    const at = (row: HTMLTableRowElement) => {
      const m = new Map<number, HTMLTableCellElement>();
      let c = 0;
      for (const cell of row.cells) {
        if (cell.colSpan === 1) m.set(c, cell);
        c += cell.colSpan;
      }
      return m;
    };
    const heads = at(head);
    const body = [...table.tBodies]
      .flatMap((b) => [...b.rows])
      .filter((r) => {
        const q = r.getBoundingClientRect();
        return q.height > 0 && q.bottom > 0 && q.top < vh && r.cells.length > 1;
      });
    if (body.length < 3) continue;
    const span = (rs: R[]) =>
      rs.length ? { l: Math.min(...rs.map((q) => q.l)), r: Math.max(...rs.map((q) => q.r)) } : null;
    let paged = false;
    const wide: string[] = [];
    for (const [c, th] of heads) {
      const thS = getComputedStyle(th);
      if (thS.display === "none") {
        paged = true;
        continue;
      }
      const name = (th.textContent ?? "").trim();
      const hw = th.getBoundingClientRect().width;
      if (!name || hw <= 0) continue;
      const label = th.querySelector(".MuiTableSortLabel-root") ?? th;
      const hs = span(shownRects(label));
      const cells = body.map((r) => at(r).get(c)).filter((x): x is HTMLTableCellElement => !!x);
      const texts = cells.map((x) => (x.textContent ?? "").trim());
      const rects = cells.flatMap((x) => shownRects(x));
      const cs = span(rects);
      // A column whose only content is a "no value" mark, standing off the
      // middle of its header (a lone "·" at the far end of a wide column).
      const marks = rects.filter((q) => q.r - q.l <= 8);
      if (
        hs &&
        cells.length >= 3 &&
        texts.every((x) => NO_VALUE_TEXT.test(x)) &&
        texts.some((x) => x) &&
        marks.length === rects.length &&
        cs &&
        Math.abs((cs.l + cs.r) / 2 - (hs.l + hs.r) / 2) > Math.max(12, (hs.r - hs.l) / 3)
      )
        misplaced.push(`column "${name.slice(0, 20)}" holds only a "no value" mark off its header`);
      else if (hs && cs && (cs.l - hs.r > 32 || hs.l - cs.r > 32))
        misplaced.push(
          `column "${name.slice(0, 20)}" header ${Math.round(Math.max(cs.l - hs.r, hs.l - cs.r))}px from its content`,
        );
      // What the column needs: its header word with its arrow, or its widest
      // value — the rest of its width is room it wastes.
      const pad = parseFloat(thS.paddingLeft) + parseFloat(thS.paddingRight);
      // Every row's value counts, the ones scrolled out of sight too: the
      // column is cut for the widest of them.
      const content = (x: Element) => {
        // Its words and pictures, not a block that runs to the cell's edge.
        const qs: DOMRect[] = [...x.querySelectorAll("img, svg, button")].map((e) =>
          e.getBoundingClientRect(),
        );
        const walk = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (!n.textContent!.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          qs.push(range.getBoundingClientRect());
        }
        const seen = qs.filter((q) => q.width > 0);
        return seen.length
          ? Math.max(...seen.map((q) => q.right)) - Math.min(...seen.map((q) => q.left))
          : 0;
      };
      const all = [...table.tBodies]
        .flatMap((b) => [...b.rows])
        .map((r) => at(r).get(c))
        .filter((x): x is HTMLTableCellElement => !!x && x.getBoundingClientRect().height > 0);
      const need =
        Math.max(
          label.getBoundingClientRect().width,
          ...cells.map((x) => {
            const q = span(shownRects(x));
            return q ? q.r - q.l : 0;
          }),
          ...all.map(content),
        ) + pad;
      // Paged, a column far wider than it needs holds room a hidden one wants
      // — but the widest (the name) takes what the fewest pages leave over
      // (`useColumnPages`).
      const widest = Math.max(...[...heads.values()].map((h) => h.getBoundingClientRect().width));
      if (hw < widest && hw - need > 48 && hw > 2 * need)
        wide.push(`column "${name.slice(0, 20)}" ${Math.round(hw)}px holds ${Math.round(need)}`);
    }
    // Paged means a page strip picks the columns (a phone's list that keeps
    // the first few is no paging).
    let strip = false;
    for (let p = table.parentElement, i = 0; p && i < 5 && !strip; p = p.parentElement, i++)
      strip = [...p.querySelectorAll("[role=tablist]")].some((l) => !l.contains(table));
    if (paged && strip) {
      const box = table.parentElement!.getBoundingClientRect().width;
      const unused = box - table.getBoundingClientRect().width;
      if (unused > Math.max(120, 0.15 * box))
        misplaced.push(`paged table leaves ${Math.round(unused)}px of ${Math.round(box)} unused`);
      for (const w of wide) misplaced.push(`paged table: ${w}`);
    }
  }
  // ---- THE HONEST GATE (round 3): what three reviewers found by eye ----
  const honest: Record<string, string[]> = {
    headerBudget: [],
    columnPages: [],
    cardFill: [],
    blankBand: [],
    innerScroll: [],
    tabPick: [],
    viewSwitch: [],
    imageOverlap: [],
    labelRow: [],
    ellipsisRoom: [],
    loneToggle: [],
  };
  const phoneVp = vw <= 640;
  const wideVp = vw >= 960;
  const body = document.querySelector<HTMLElement>("[data-page-body]");
  const bodyR = body?.getBoundingClientRect();
  const leafCards = cards.filter((c) => !cards.some((o) => o !== c && c.contains(o)));
  // H. A phone's first real content (a leaf card, a table row, a list item)
  // starts within the top quarter of the screen.
  // Only as the page opens: a state scrolled down (a row picked far below)
  // has its first content above the screen on purpose.
  const scrolled =
    body != null &&
    [body, ...body.querySelectorAll<HTMLElement>("*")].some(
      (el) => el.scrollTop > 0 && /auto|scroll/.test(getComputedStyle(el).overflowY),
    );
  if (phoneVp && body && !scrolled) {
    // A card that holds the tab strip is the page's frame, not its content;
    // a list's group heading (`data-content-row`) is content.
    const contentCards = cards.filter((c) => !c.querySelector("[role=tablist]"));
    const firsts = [
      ...contentCards,
      ...body.querySelectorAll(
        "tbody tr, [role=listitem], [role=row], li, [data-board-card], [data-content-row]",
      ),
    ].filter(
      (e) =>
        body.contains(e) &&
        shown(e) &&
        !e.closest("[role=tablist], [role=dialog], .MuiPopover-root") &&
        e.getBoundingClientRect().height >= 24,
    );
    const top = Math.min(...firsts.map((e) => e.getBoundingClientRect().top).filter((t) => t >= 0));
    if (Number.isFinite(top) && top > 0.25 * vh)
      honest.headerBudget.push(`first content at ${Math.round(top)} of ${vh}`);
  }
  // J. A table paged by columns: four figures a page at least, and its
  // shown columns fill the box (15 % unused at most).
  for (const table of document.querySelectorAll<HTMLTableElement>("table")) {
    if (!shown(table) || !table.tHead) continue;
    const head = table.tHead.rows[table.tHead.rows.length - 1];
    if (!head) continue;
    const cells = [...head.cells];
    const hiddenCols = cells.filter((c) => getComputedStyle(c).display === "none").length;
    if (!hiddenCols) continue;
    // Paged means a page strip picks the columns: a phone's list that keeps
    // its first few (a tap opens the rest) is no paging.
    let pagedBy = false;
    for (let p = table.parentElement, i = 0; p && i < 6 && !pagedBy; p = p.parentElement, i++)
      pagedBy = [...p.querySelectorAll("[role=tablist]")].some((l) => !l.contains(table));
    if (!pagedBy) continue;
    const shownCols = cells.filter((c) => getComputedStyle(c).display !== "none");
    const data = shownCols.filter((c) => (c.textContent ?? "").trim()).length - 1;
    if (data < 4) honest.columnPages.push(`paged table shows ${data} data columns`);
    // The room a page leaves stands at the row's END (user decision,
    // round 4): the mid-row gap is measured for every table below.
  }
  // J. A wide table packs its columns: no gap mid-row (the room left over
  // stands at the row's end). Measured on what each column shows, header
  // and the rows on screen.
  for (const table of document.querySelectorAll<HTMLTableElement>("table")) {
    if (!shown(table) || !table.tHead) continue;
    const head = table.tHead.rows[table.tHead.rows.length - 1];
    if (!head || getComputedStyle(head).display !== "table-row") continue;
    const rows = [head, ...[...table.tBodies].flatMap((b) => [...b.rows]).slice(0, 12)];
    const spans: { l: number; r: number; name: string }[] = [];
    for (const [i, th] of [...head.cells].entries()) {
      if (getComputedStyle(th).display === "none" || th.colSpan !== 1) continue;
      const rs = rows.flatMap((r) => {
        const c = r.cells[i];
        return c && c.colSpan === 1 ? shownRects(c) : [];
      });
      if (rs.length)
        spans.push({
          l: Math.min(...rs.map((q) => q.l)),
          r: Math.max(...rs.map((q) => q.r)),
          name: (th.textContent ?? "").trim().slice(0, 16),
        });
    }
    for (let i = 1; i < spans.length; i++) {
      const gap = spans[i]!.l - spans[i - 1]!.r;
      if (gap > 64)
        honest.columnPages.push(
          `gap of ${Math.round(gap)}px mid-row between "${spans[i - 1]!.name}" and "${spans[i]!.name}"`,
        );
    }
  }
  // K. A card's content uses its width (C/E/G): what it shows spans 65 % of
  // the card at least. Prose wraps to the width anyway; a card whose words
  // are a paragraph is no case.
  if (wideVp)
    for (const card of leafCards) {
      const r = card.getBoundingClientRect();
      if (r.width < 300 || r.height < 80) continue;
      // A table packed to its left edge leaves its room at the row's end on
      // purpose (user decision, round 4).
      if (card.querySelector("table tbody tr, [data-packed]")) continue;
      // A card cut by the fold or its scroller shows a part of itself: the
      // full-page measure judges it whole.
      const clip = clipOf(card);
      if (!clip || clip.t > r.top + 1 || clip.b < r.bottom - 1) continue;
      const rs = shownRects(card);
      if (!rs.length) continue;
      const prose = [...card.querySelectorAll("p, .MuiTypography-root")].some(
        (e) => (e.textContent ?? "").trim().length > 120,
      );
      if (prose) continue;
      // One line of words alone in a card is an empty state ("Pick a place
      // on the left."), not a layout that wastes the card.
      if (
        new Set(rs.map((q) => Math.round(q.t / 4))).size <= 2 &&
        card.querySelectorAll("img, input, button").length === 0
      )
        continue;
      const span = Math.max(...rs.map((q) => q.r)) - Math.min(...rs.map((q) => q.l));
      const cs = getComputedStyle(card);
      const inner = r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (span < 0.65 * inner)
        honest.cardFill.push(
          `card ${describe(card).slice(0, 40)} content ${Math.round(span)} of ${Math.round(inner)}`,
        );
    }
  // L. A blank band at the page's foot: content goes on below the fold of a
  // scroll box while the page's own area ends empty (above the bottom bar).
  if (body && bodyR) {
    const more = [body, ...body.querySelectorAll<HTMLElement>("*")].some((el) => {
      const st = getComputedStyle(el);
      return (
        /auto|scroll/.test(st.overflowY) &&
        el.clientHeight > 100 &&
        el.scrollTop + el.clientHeight < el.scrollHeight - 1 &&
        el.getBoundingClientRect().bottom > bodyR.bottom - 4
      );
    });
    const rs = shownRects(body);
    const end = rs.length ? Math.max(...rs.map((q) => q.b)) : bodyR.top;
    if (more && bodyR.bottom - end > 48)
      honest.blankBand.push(`page ends ${Math.round(bodyR.bottom - end)}px above its edge`);
  }
  // M. Inner scroll boxes: none on a phone (the page scrolls); elsewhere
  // its scrollbar and a row cut at its edge are the hint, never a fade
  // (gate Z counts a fade). Exempt: a box marked `data-own-scroll` (its reason in the code).
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (el === body || !body?.contains(el) || inOverlay(el) || !shown(el)) continue;
    const st = getComputedStyle(el);
    if (!/auto|scroll/.test(st.overflowY) || el.scrollHeight <= el.clientHeight + 1) continue;
    if (el.clientHeight < 60) continue;
    const exemptBox = el.closest("[data-own-scroll]");
    if (exemptBox) {
      exempt.push(
        `own scroll ${describe(el).slice(0, 40)}: ${exemptBox.getAttribute("data-own-scroll")}`,
      );
      continue;
    }
    // The page's own column scrolling: a box across the page that runs to
    // its foot (under a pinned tab band) is the page, not a box in it.
    const er = el.getBoundingClientRect();
    // (A pinned action bar under it, the Optimizer's run bar, is the page's foot.)
    if (bodyR && er.width > 0.6 * bodyR.width && er.bottom >= bodyR.bottom - 90) continue;
    if (phoneVp) honest.innerScroll.push(`phone inner scroll ${describe(el).slice(0, 40)}`);
  }
  // Z. The scroll rules (`docs/ui-rules.md`, "One vertical scrollbar in a
  // stack"): no box that scrolls inside another that scrolls; no tab strip
  // that scrolls away; a card's head stays in view while its card is; no
  // fade; on a phone no card scrolls inside. A box marked `data-own-scroll`
  // is exempt (its reason in the code).
  const scrollRules: string[] = [];
  const scrollsY = (el: Element) =>
    /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1;
  const scrollers = [...document.querySelectorAll<HTMLElement>("body *")].filter(
    (el) => shown(el) && scrollsY(el) && el.clientHeight >= 60 && !el.closest("[data-own-scroll]"),
  );
  const scrollerOf = (el: Element) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (scrollsY(p)) return p;
    return null;
  };
  for (const el of scrollers) {
    const outer = scrollerOf(el);
    if (outer && outer.clientHeight >= 60 && !outer.closest("[data-own-scroll]"))
      scrollRules.push(`nested ${describe(el).slice(0, 36)} in ${describe(outer).slice(0, 30)}`);
    // The app's phone class (`data-touch` on the root), not the survey's
    // narrow sizes: a 640-px window is still laid out as a board.
    if (document.documentElement.hasAttribute("data-touch") && el.closest(".MuiPaper-root"))
      scrollRules.push(`phone in-card scroll ${describe(el).slice(0, 40)}`);
  }
  // A strip scrolls away when nothing between it and the box that scrolls
  // it is sticky. A table's column pager is gate X's.
  for (const list of document.querySelectorAll("[role=tablist]")) {
    if (!shown(list) || list.closest("[data-own-scroll], table")) continue;
    const box = scrollerOf(list);
    if (!box || box.clientHeight < 60) continue;
    let pinned = false;
    for (let p: Element | null = list; p && p !== box; p = p.parentElement)
      if (getComputedStyle(p).position === "sticky") pinned = true;
    if (!pinned) scrollRules.push(`tab strip scrolls away ${describe(list).slice(0, 40)}`);
  }
  // A card's head: scroll its card's top out of view and the head must
  // still be at the top of what shows. Read, then put the box back.
  for (const head of document.querySelectorAll<HTMLElement>("[data-card-head]")) {
    if (!shown(head)) continue;
    const card = head.closest<HTMLElement>(".MuiPaper-root");
    const box = scrollerOf(head);
    if (!card || !box || box.closest("[data-own-scroll]")) continue;
    const cr = card.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    const room = cr.height - head.offsetHeight - 80;
    if (room <= 0 || cr.height <= box.clientHeight / 2) continue;
    const was = box.scrollTop;
    box.scrollTop = was + (cr.top - br.top) + Math.min(room, 200);
    const moved = box.scrollTop !== was;
    const hr = head.getBoundingClientRect();
    const top = box.getBoundingClientRect().top;
    box.scrollTop = was;
    if (moved && hr.top < top - 1)
      scrollRules.push(`card head scrolls away ${describe(card).slice(0, 40)}`);
  }
  // A card alone in its column fills the column and scrolls its body under
  // its head: the page or the column around it never scrolls it (`docs/ui-rules.md`,
  // "A card alone in its column"). Not on a phone, whose page scrolls.
  const cardOf = (head: Element) => head.closest(".MuiPaper-root");
  for (const box of scrollers) {
    if (touch || box.closest(".MuiPaper-root")) continue;
    const cards = [...box.querySelectorAll("[data-card-head]")]
      .map(cardOf)
      .filter((c): c is Element => !!c && shown(c) && !c.parentElement?.closest(".MuiPaper-root"));
    // Its cards, less what scrolls in a box of its own inside it.
    const own = cards.filter((c) => scrollerOf(c) === box);
    if (own.length !== 1 || cards.length !== 1) continue;
    const cr = own[0]!.getBoundingClientRect();
    if (cr.height > box.clientHeight / 2)
      scrollRules.push(`lone card scrolls with its column ${describe(own[0]!).slice(0, 40)}`);
  }
  // The same card beside others: alone in its column of a box that holds
  // columns side by side, with a list that could scroll under its head
  // (`FitScroll`), it runs past the box and makes the whole box scroll — one
  // tall card scrolls the tab (Live Arena's Splits beside its season).
  for (const box of scrollers) {
    if (touch || box.closest(".MuiPaper-root")) continue;
    const own = [...box.querySelectorAll("[data-card-head]")]
      .map(cardOf)
      .filter(
        (c): c is Element =>
          !!c && shown(c) && !c.parentElement?.closest(".MuiPaper-root") && scrollerOf(c) === box,
      );
    if (own.length < 2) continue;
    const foot = box.getBoundingClientRect().bottom;
    for (const c of own) {
      const r = c.getBoundingClientRect();
      const mate = own.some((o) => {
        const q = o.getBoundingClientRect();
        return o !== c && q.left < r.right - 1 && q.right > r.left + 1;
      });
      if (!mate && r.bottom > foot + 1 && c.querySelector("[data-fit]"))
        scrollRules.push(`card alone in its column scrolls its tab ${describe(c).slice(0, 40)}`);
    }
  }
  // A tab strip pinned in a box that scrolls: the whole tab moves under the
  // strips and the bar runs up beside them. Not on a phone, whose page
  // scrolls under its band, nor on a page laid out as a flow
  // (`data-page-flow`); elsewhere what scrolls is under the strips.
  for (const box of scrollers) {
    if (touch || box.closest(".MuiPaper-root") || box.querySelector("[data-page-flow]")) continue;
    const strip = [...box.querySelectorAll("[role=tablist]")].find((list) => {
      // A card's own strip (Strongest champions' one to four) is its head's.
      if (
        !shown(list) ||
        list.closest("[data-own-scroll], table, .MuiPaper-root") ||
        scrollerOf(list) !== box
      )
        return false;
      for (let p: Element | null = list; p && p !== box; p = p.parentElement)
        if (getComputedStyle(p).position === "sticky") return true;
      return false;
    });
    if (strip) scrollRules.push(`page scrolls under its tab strips ${describe(box).slice(0, 40)}`);
  }
  // A pinned head is opaque: what scrolls under it never shows through.
  for (const el of document.querySelectorAll<HTMLElement>("[data-card-head]")) {
    if (!shown(el) || getComputedStyle(el).position !== "sticky") continue;
    const bg = getComputedStyle(el).backgroundColor;
    const alpha = /rgba?\(([^)]+)\)/
      .exec(bg)?.[1]
      ?.split(/[,/ ]+/)
      .filter(Boolean)[3];
    if (bg === "transparent" || (alpha != null && parseFloat(alpha) < 1))
      scrollRules.push(`see-through pinned head ${describe(el).slice(0, 40)} ${bg}`);
  }
  // Who owns the scroll, for the script to hold one owner per size class:
  // each fitted list's choice (`FitScroll`'s `data-fit`) by its card's title,
  // and whether the page or a card scrolls now (neither: the content fits).
  const titleOf = (el: Element) =>
    (
      el.closest(".MuiPaper-root")?.querySelector("[data-card-head]")?.firstElementChild
        ?.firstElementChild?.textContent ?? "?"
    ).trim();
  const fits: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("[data-fit]")) {
    if (!shown(el)) continue;
    // A fitted list whose rows reach past its box by less than a whole pixel
    // (`scrollHeight` says it fits): a scrollbar over nothing to scroll.
    const rows = document.createRange();
    rows.selectNodeContents(el);
    const reach =
      rows.getBoundingClientRect().bottom + parseFloat(getComputedStyle(el).paddingBottom);
    if (
      el.dataset.fit === "fit" &&
      el.scrollHeight <= el.clientHeight &&
      reach > el.getBoundingClientRect().bottom
    )
      scrollRules.push(`scrollbar over nothing ${describe(el).slice(0, 40)}`);
    let name = titleOf(el);
    for (let n = 2; fits.some((f) => f.startsWith(`${name}=`)); n++) name = `${titleOf(el)}#${n}`;
    fits.push(`${name}=${el.dataset.fit}`);
  }
  const pageBox = document.querySelector("[data-page-body]");
  const pageScrolls = pageBox != null && scrollsY(pageBox);
  const cardScrolls = scrollers.filter((el) => el.closest(".MuiPaper-root")).map(titleOf);
  const scrollOwner = {
    fits,
    now: pageScrolls ? "page" : cardScrolls.length ? `card ${cardScrolls.join("|")}` : null,
  };
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (!shown(el)) continue;
    const st = getComputedStyle(el);
    // A fade on a box that scrolls (a picture's own fade is art, not a hint).
    if (!/auto|scroll/.test(st.overflowY + st.overflowX)) continue;
    if (/gradient/.test(st.maskImage) || /gradient/.test(st.webkitMaskImage))
      scrollRules.push(`fade ${describe(el).slice(0, 40)}`);
  }
  // O. A view picked by a dropdown or a bare segmented control: a tab that
  // opens a menu (other than the strip's own overflow glyph), or a toggle
  // group with no caption before it (a value row always names itself).
  for (const tab of document.querySelectorAll("[role=tab][aria-haspopup]"))
    if (!tab.hasAttribute("data-more-tab") && shown(tab))
      honest.viewSwitch.push(`dropdown as tab ${describe(tab)}`);
  // Whole on the screen and inside every box that clips it (a page column
  // scrolled under the bottom bar shows a part of it).
  const onScreen = (r: DOMRect, el?: Element) => {
    if (!(r.top >= 0 && r.bottom <= vh && r.left >= 0 && r.right <= vw)) return false;
    const c = el && clipOf(el);
    return !el || (c != null && c.t <= r.top + 1 && c.b >= r.bottom - 1);
  };
  for (const g of document.querySelectorAll<HTMLElement>(".MuiToggleButtonGroup-root")) {
    if (!shown(g) || inOverlay(g) || g.closest("header, nav")) continue;
    const gr = g.getBoundingClientRect();
    if (!onScreen(gr, g)) continue;
    // A caption: words before it on its line, or just above it — looked for
    // in the boxes around it up to its card.
    let cap = false;
    for (let p = g.parentElement, i = 0; p && i < 10 && !cap; p = p.parentElement, i++) {
      cap = shownRects(p).some(
        (q) =>
          !(
            q.l >= gr.left - 1 &&
            q.r <= gr.right + 1 &&
            q.t >= gr.top - 1 &&
            q.b <= gr.bottom + 1
          ) &&
          ((q.r <= gr.left + 2 && q.b > gr.top + 2 && q.t < gr.bottom - 2) ||
            (q.b <= gr.top + 2 && gr.top - q.b < 40 && q.l < gr.right && q.r > gr.left - 240)),
      );
      if (parseFloat(getComputedStyle(p).borderLeftWidth) > 0) break;
    }
    if (!cap)
      honest.viewSwitch.push(`segmented control with no caption ${describe(g).slice(0, 50)}`);
  }
  // S. Pictures laid over each other (portraits, icons) — a badge on its
  // own tile is no case.
  const pics = [...document.querySelectorAll("img")].filter((e) => {
    const r = e.getBoundingClientRect();
    // Portraits and pictures, not a status mark's pile (16 px glyphs).
    return shown(e) && r.width >= 24 && r.height >= 24 && !inOverlay(e);
  });
  for (let i = 0; i < pics.length && honest.imageOverlap.length < 10; i++)
    for (let j = i + 1; j < pics.length; j++) {
      // As drawn: a picture scrolled out of its list draws nothing over the
      // one that took its place.
      const ca = clipOf(pics[i]!);
      const cb = clipOf(pics[j]!);
      if (!ca || !cb) continue;
      const a = pics[i]!.getBoundingClientRect();
      const b = pics[j]!.getBoundingClientRect();
      const w = Math.min(ca.r, cb.r) - Math.max(ca.l, cb.l);
      const h = Math.min(ca.b, cb.b) - Math.max(ca.t, cb.t);
      if (w <= 4 || h <= 4 || badgeOnTile(pics[i]!, pics[j]!)) continue;
      // One drawn over the other on purpose (a frame on a portrait).
      if (w >= 0.9 * Math.min(a.width, b.width) && h >= 0.9 * Math.min(a.height, b.height))
        continue;
      const pic = (e: Element, q: DOMRect) =>
        `${(e.getAttribute("alt") || (e.getAttribute("src") ?? "").slice(-24)).slice(0, 24)} ` +
        `${Math.round(q.width)}×${Math.round(q.height)}@${Math.round(q.left)},${Math.round(q.top)}`;
      honest.imageOverlap.push(
        `pictures overlap ${pic(pics[i]!, a)} × ${pic(pics[j]!, b)} (${Math.round(w)}×${Math.round(h)})`,
      );
    }
  // T. In a table row, a label on another line than its value: a stacked
  // cell (`data-label`) taller than one line, or a row's cells whose first
  // words stand on different lines.
  for (const td of document.querySelectorAll<HTMLElement>("td[data-label]")) {
    if (!td.dataset.label || !shown(td)) continue;
    const st = getComputedStyle(td);
    if (getComputedStyle(td, "::before").content === "none" || st.display === "table-cell")
      continue;
    // A one-line flex row cannot put its label on another line: a tall
    // control beside it (a picker over a toggle) is no wrap.
    if (/flex/.test(st.display) && st.flexWrap === "nowrap" && st.flexDirection === "row") continue;
    const line = parseFloat(st.lineHeight) || 1.5 * parseFloat(st.fontSize);
    if (td.getBoundingClientRect().height > 2.2 * line)
      honest.labelRow.push(`cell "${td.dataset.label}" wraps its value under its label`);
  }
  for (const tr of document.querySelectorAll<HTMLTableRowElement>("tbody tr")) {
    if (!shown(tr) || getComputedStyle(tr).display !== "table-row") continue;
    const tops: number[] = [];
    for (const c of tr.cells) {
      const rs = shownRects(c);
      if (rs.length) tops.push(Math.min(...rs.map((q) => q.t)));
    }
    const rh = tr.getBoundingClientRect().height;
    if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > Math.max(16, 0.6 * rh))
      honest.labelRow.push(`row ${describe(tr).slice(0, 40)}: cells on different lines`);
    if (honest.labelRow.length > 10) break;
  }
  // U. Words ellipsed while their row has 80 px free.
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (!shown(el) || el.closest("nav, [role=tablist]") || inOverlay(el)) continue;
    const st = getComputedStyle(el);
    if (st.textOverflow !== "ellipsis" || el.scrollWidth <= el.clientWidth + 1) continue;
    const r = el.getBoundingClientRect();
    // Its row's words are read where they show: one scrolled away reads as
    // room.
    if (!onScreen(r, el)) continue;
    let row: HTMLElement | null = el.parentElement;
    while (row && row !== document.body) {
      const rs = getComputedStyle(row);
      if (
        row.matches("td, th, [role=cell]") ||
        parseFloat(rs.borderLeftWidth) > 0 ||
        (/flex/.test(rs.display) &&
          rs.flexDirection === "row" &&
          row.getBoundingClientRect().width > r.width + 80)
      )
        break;
      row = row.parentElement;
    }
    if (!row || row === document.body) continue;
    const rr = row.getBoundingClientRect();
    const rs = getComputedStyle(row);
    const innerR = rr.right - parseFloat(rs.paddingRight) - parseFloat(rs.borderRightWidth);
    const same = shownRects(row).filter((q) => q.b > r.top + 2 && q.t < r.bottom - 2);
    const end = same.length ? Math.max(...same.map((q) => q.r), r.right) : r.right;
    if (innerR - end >= 80)
      honest.ellipsisRoom.push(
        `ellipsed ${describe(el).slice(0, 40)} with ${Math.round(innerR - end)}px free`,
      );
    if (honest.ellipsisRoom.length > 12) break;
  }
  // V. A phone's switch alone on its own line under its label.
  if (touch)
    for (const sw of document.querySelectorAll<HTMLElement>(".MuiSwitch-root")) {
      if (!shown(sw) || inOverlay(sw)) continue;
      const r = sw.getBoundingClientRect();
      if (!onScreen(r, sw)) continue;
      const host = sw.closest("[role=group], label, li, tr") ?? sw.parentElement?.parentElement;
      if (!host) continue;
      const beside = shownRects(host).some(
        (q) => (q.r <= r.left || q.l >= r.right) && q.b > r.top + 4 && q.t < r.bottom - 4,
      );
      if (!beside)
        honest.loneToggle.push(`switch alone on its line in ${describe(host).slice(0, 40)}`);
    }
  // ONE RULE FOR EVERY TABLE (`docs/ui-rules.md`, "A wide table scrolls
  // sideways in its own box"): every column stays in the one table at every
  // width. Two ways round it, each a gate.
  // The tables: real ones, ARIA ones, and a CSS grid whose rows span its
  // tracks (`subgrid` rows, the stage table's rows).
  const gridRowsOf = (g: Element) =>
    [...g.children].filter((c) => {
      const s = getComputedStyle(c);
      return s.gridColumnStart === "1" && s.gridColumnEnd === "-1" && /grid|flex/.test(s.display);
    });
  const tables = [
    ...document.querySelectorAll<HTMLElement>("table, [role=table], [role=grid]"),
    ...[...document.querySelectorAll<HTMLElement>("body *")].filter(
      (el) =>
        getComputedStyle(el).display === "grid" &&
        (el.querySelector(":scope > [data-stage-head]") != null || gridRowsOf(el).length > 1),
    ),
  ].filter((el) => shown(el) && !el.closest("nav, [role=dialog]"));
  const cellText = (el: Element) =>
    [
      (el.textContent ?? "").trim(),
      ...[...el.querySelectorAll<HTMLInputElement>("input")].map((i) => i.value.trim()),
    ].filter(Boolean);
  // X. A tab strip that splits ONE table's columns by width: a strip whose
  // tab names are the table's own column heads ("HP", "HP – Blessing", an
  // enemy's name), standing right above the table or inside its box — or
  // any strip a column pager marks (`data-column-pages`, the "Columns"
  // strip of the old pagers).
  const columnPager: string[] = [];
  for (const l of document.querySelectorAll<HTMLElement>("[role=tablist]")) {
    if (!shown(l) || l.closest("nav")) continue;
    const tabs = [...l.querySelectorAll("[role=tab]")].map((x) => (x.textContent ?? "").trim());
    if (l.closest("[data-column-pages]") || l.getAttribute("aria-label") === "Columns") {
      columnPager.push(`pager strip "${tabs.join(" | ").slice(0, 60)}"`);
      continue;
    }
    // The table it pages: the next table down within its six nearest boxes
    // (a strip is a few boxes deep in its own frame).
    let table: HTMLElement | undefined;
    for (let p = l.parentElement, i = 0; p && i < 6 && !table; p = p.parentElement, i++)
      table = tables.find(
        (tb) =>
          p.contains(tb) &&
          !tb.contains(l) &&
          l.compareDocumentPosition(tb) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    if (!table) continue;
    const headRow =
      table instanceof HTMLTableElement
        ? (table.tHead?.rows[table.tHead.rows.length - 1] ?? table.rows[0])
        : (table.querySelector(":scope > [data-stage-head], [role=row]") ??
          gridRowsOf(table)[0] ??
          table);
    if (!headRow) continue;
    // Its DATA heads: the first column names the rows, never a page.
    const heads = [...headRow.children]
      .slice(1)
      .flatMap(cellText)
      .filter((x) => x.length > 2 && x.length < 40);
    const names = (tab: string) =>
      tab
        .split(" – ")
        .map((s) => s.trim())
        .every((s) => heads.some((h) => s === h || s.startsWith(`${h} `)));
    // The tab picked names the columns on show: the strip pages them.
    const picked = l.querySelector("[role=tab][aria-selected=true]");
    const label = (picked?.textContent ?? "").trim();
    if (heads.length && tabs.length > 1 && label && names(label))
      columnPager.push(
        `tabs "${tabs.join(" | ").slice(0, 60)}" page ${describe(table).slice(0, 40)}`,
      );
  }
  // Y. A table row whose cells STACK: a cell that starts under an earlier
  // one in the same row (a wrapping flex row, a block of "label value"
  // lines). A cell of two lines stays beside its neighbours — its row is
  // taller, but every cell still shares its band — so it is no finding;
  // neither is a cell across the whole row (an opened row's detail, a
  // group's heading), which is a line of its own by design.
  const stackedRows: string[] = [];
  for (const table of tables) {
    const rows =
      table instanceof HTMLTableElement
        ? [...table.rows]
        : [
            ...table.querySelectorAll<HTMLElement>(":scope [role=row], :scope > [data-stage-row]"),
            ...gridRowsOf(table),
          ];
    for (const row of rows) {
      if (!shown(row)) continue;
      const rr = row.getBoundingClientRect();
      const cells = [...row.children].filter((c) => {
        const q = c.getBoundingClientRect();
        const s = getComputedStyle(c);
        return (
          q.width > 0 &&
          q.height > 0 &&
          s.position !== "absolute" &&
          s.position !== "fixed" &&
          q.width < 0.9 * rr.width &&
          !(c instanceof HTMLTableCellElement && c.dataset.col === "all")
        );
      });
      const at = cells.findIndex((c, i) => {
        const q = c.getBoundingClientRect();
        return cells.slice(0, i).some((e) => {
          const p = e.getBoundingClientRect();
          return q.top >= p.bottom - 1 && q.left < p.right - 1;
        });
      });
      if (at > 0) stackedRows.push(`row ${describe(row).slice(0, 50)}: cell ${at + 1} under`);
      if (stackedRows.length > 10) break;
    }
  }
  // W. A row's "⋯" is its last item, pinned to the row's right edge
  // (`docs/ui-rules.md`): nothing to its right, no blank stretch behind it.
  // The row is the outermost box around it that still lays its parts side
  // by side (a card's header, a list row, a toolbar) — a box that stacks
  // the ⋯'s branch over or under others is past the row — or the first
  // frame on the way (a card, an outlined chip). A hover-revealed ⋯ counts:
  // its box is reserved.
  const moreNotEnd: string[] = [];
  const mores = new Set<Element>(document.querySelectorAll('button[aria-label="More"]'));
  for (const s of document.querySelectorAll('svg[data-testid="MoreHorizRoundedIcon"]')) {
    const b = s.closest("button, [role=button]");
    if (b) mores.add(b);
  }
  for (const b of mores) {
    if (!visible(b) || inOverlay(b) || b.closest("nav, [role=dialog]")) continue;
    const r = b.getBoundingClientRect();
    if (r.right <= 0 || r.left >= vw) continue;
    const vOverlap = (a: DOMRect, c: DOMRect) =>
      Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 0.5 * Math.min(a.height, c.height);
    let row: Element = b;
    let pads = 0;
    for (let p = b.parentElement; p && p !== document.body; p = p.parentElement) {
      const branch = row.getBoundingClientRect();
      const others = [...p.children].filter((c) => !c.contains(b) && visible(c));
      if (others.length && !others.some((c) => vOverlap(c.getBoundingClientRect(), branch))) break;
      pads += parseFloat(getComputedStyle(row).paddingRight) || 0;
      row = p;
      const s = getComputedStyle(p);
      if (parseFloat(s.borderLeftWidth) > 0 || s.overflowX !== "visible") break;
    }
    if (row === b) continue;
    const rr = row.getBoundingClientRect();
    const rs = getComputedStyle(row);
    const innerR = rr.right - parseFloat(rs.paddingRight) - parseFloat(rs.borderRightWidth);
    const band = (q: DOMRect) =>
      Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 0.5 * Math.min(q.height, r.height);
    const after = content.filter((o) => {
      if (o === b || b.contains(o) || o.contains(b) || !row.contains(o)) return false;
      const q = o.getBoundingClientRect();
      return q.width > 0 && q.left >= r.right - 2 && band(q);
    });
    const line = `${describe(row).slice(0, 50)} (⋯ at ${Math.round(r.left)},${Math.round(r.top)})`;
    if (after.length) moreNotEnd.push(`⋯ before ${describe(after[0]!).slice(0, 30)} in ${line}`);
    else if (innerR - r.right > 12 + pads)
      moreNotEnd.push(`⋯ ${Math.round(innerR - r.right)}px short of the end of ${line}`);
  }
  return {
    honest,
    gate: {
      overlaps: overlapsOnly,
      sideways,
      cutNoHover,
      stolen,
      smallTargets: touch ? smallTargets : [],
      hoverNoTap,
      laneHoles,
      allyTop,
      toolbarWraps,
      misplaced,
      exempt,
      moreNotEnd,
      columnPager,
      stackedRows,
      scrollRules,
      scrollOwner,
    },
    viewport: { w: vw, h: window.innerHeight },
    overlaps,
    smallTargets,
    sideScroll,
    docOverflowX: doc.scrollWidth - doc.clientWidth,
    docOverflowY: doc.scrollHeight - doc.clientHeight,
    mainOverflowX: main ? main.scrollWidth - main.clientWidth : 0,
    mainOverflowY: main ? main.scrollHeight - main.clientHeight : 0,
    grids,
    pastRight,
    clippedCount,
    clipped,
  };
}

/** R. REPEATED WORDS (`docs/ui-rules.md`, "A glyph before a word"): each
 *  visible short text of the page body, counted, outside table and card
 *  heads (a head says its word once on purpose) and outside hovers. */
function leafWords(): Record<string, number> {
  const root = document.querySelector("[data-page-body]") ?? document.body;
  const out: Record<string, number> = {};
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = (n.textContent ?? "").trim();
    if (!text || text.length > 48 || !/\p{L}{2}/u.test(text)) continue;
    const el = n.parentElement;
    if (!el || !el.getClientRects().length || getComputedStyle(el).visibility === "hidden")
      continue;
    if (el.closest("th, thead, [role=columnheader], [role=tooltip], [data-head]")) continue;
    out[text] = (out[text] ?? 0) + 1;
  }
  return out;
}

/** The catalog phrases gate R reads: each en-US value up to 48 characters
 *  as a pattern (a placeholder matches anything), bucketed by a word of its
 *  own so a text is tried against a few, not all. A key marked
 *  `// glyph-allow: <reason>` on the line above it is left out. */
const PHRASES = (() => {
  const src = readFileSync("src/i18n/catalogs/en-US.ts", "utf8").split("\n");
  const allowed = new Set<string>();
  src.forEach((line, i) => {
    if (!/\/\/ glyph-allow:/.test(line)) return;
    const key = /^\s*"([^"]+)":/.exec(src[i + 1] ?? "")?.[1];
    if (key) allowed.add(key);
  });
  const buckets = new Map<string, { key: string; re: RegExp }[]>();
  for (const [key, value] of Object.entries(enUS as Record<string, string>)) {
    if (allowed.has(key) || value.length > 48 || key.startsWith("manual.")) continue;
    const words = value.replace(/\{[^}]*\}/g, " ").match(/\p{L}{2,}/gu);
    if (!words) continue;
    const re = new RegExp(
      `^${value
        .split(/\{[^}]*\}/)
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join(".+?")}$`,
      "u",
    );
    const word = words[0]!.toLowerCase();
    buckets.set(word, [...(buckets.get(word) ?? []), { key, re }]);
  }
  return buckets;
})();

/** Gate R's findings for one shot: every catalog phrase seen six times or
 *  more, with its count. Reported, never failed (`scripts/ux-survey.mjs`). */
function repeatedPhrases(words: Record<string, number>): string[] {
  const byKey = new Map<string, number>();
  for (const [text, n] of Object.entries(words)) {
    const first = text.match(/\p{L}{2,}/u)?.[0]?.toLowerCase();
    const hit = first ? PHRASES.get(first)?.find((p) => p.re.test(text)) : undefined;
    if (hit) byKey.set(hit.key, (byKey.get(hit.key) ?? 0) + n);
  }
  return [...byKey.entries()]
    .filter(([, n]) => n >= 6)
    .sort((a, b) => b[1] - a[1])
    .map(([key, n]) => `${key} ×${n}`);
}

for (const vp of VIEWPORTS) {
  test.describe(`viewport ${vp.id}`, () => {
    test.use({
      viewport: { width: vp.w, height: vp.h },
      deviceScaleFactor: vp.dpr,
      colorScheme: "dark",
    });
    for (const p of PAGES) {
      test(`${p.key} @${vp.id}`, async ({ page }) => {
        test.setTimeout(PLAYWRIGHT_TIMEOUTS.uxSurvey);
        mkdirSync(`${OUT}/shots`, { recursive: true });
        mkdirSync(`${OUT}/metrics`, { recursive: true });
        const records: Record<string, unknown>[] = [];
        const notes: string[] = [];
        // D: every tab name met on the walk, on a strip or behind "More".
        const tabsSeen = new Set<string>();
        const writeMetrics = () =>
          writeFileSync(
            `${OUT}/metrics/${p.key}__${vp.id}.json`,
            JSON.stringify(
              { page: p.key, viewport: vp.id, notes, tabsSeen: [...tabsSeen], records },
              null,
              1,
            ),
          );
        try {
          // The creator's own built page where the app frames it: the mock's
          // stand-in path is served by no one, and a blank frame gates nothing.
          if (p.key === "sfc")
            await page.route("http://asset.localhost/**", (route) =>
              route.fulfill({ path: SFC_PAGE, contentType: "text/html" }),
            );
          await boot(page, p.boot ?? "plain", p.mocks);
          if (p.pre)
            try {
              await p.pre(page);
            } catch (e) {
              notes.push(`prep failed: ${String(e).split("\n")[0]}`);
            }
          if (!(await openNav(page, p.nav)))
            notes.push("nav button not visible; clicked by script");
          // The body follows the nav deferred (`Shell` in App.tsx): under
          // load the old page is still up when the click returns.
          await expect(page.locator(`[data-view="${p.key}"]`)).toHaveCount(1, { timeout: 15_000 });
          await settle(page);
        } catch (e) {
          // A page that never opened says so in its metrics, not by a
          // missing file.
          notes.push(`open failed: ${String(e).split("\n")[0]}`);
          writeMetrics();
          throw e;
        }

        const capture = async (tabs: string[]) => {
          await page.mouse.move(vp.w - 2, vp.h - 2);
          await settle(page);
          const name = [p.key, tabs.length ? tabs.join("-") : "main", vp.id]
            .map((s) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, ""))
            .join("__");
          await page.screenshot({ path: `${OUT}/shots/${name}.png`, animations: "disabled" });
          const m = await page.evaluate(measure);
          (m.gate as Record<string, unknown>).repeated = repeatedPhrases(
            await page.evaluate(leafWords),
          );
          // UX_DEBUG: a script body run on every shot; its answer is a note.
          if (process.env.UX_DEBUG)
            notes.push(`${name}: ${String(await page.evaluate(process.env.UX_DEBUG))}`);
          const anchor = page.locator("[role=tablist]").first();
          const overflow = (await anchor.count())
            ? await pageOverflow(anchor)
            : Math.max(m.mainOverflowY, m.docOverflowY);
          let full: string | null = null;
          if (overflow > 0) {
            // The page's own scroll box never grows for `fullPage`, so the
            // window does: tall enough to show it all, then back.
            await page.setViewportSize({ width: vp.w, height: Math.min(vp.h + overflow, 12_000) });
            await settle(page);
            full = `${name}.full.png`;
            await page.screenshot({ path: `${OUT}/shots/${full}`, animations: "disabled" });
            // The honest measures that hold for the whole page, read once more
            // with all of it on screen (what lies below the fold counts too).
            const mf = await page.evaluate(measure);
            for (const k of [
              "columnPages",
              "cardFill",
              "viewSwitch",
              "imageOverlap",
              "labelRow",
              "ellipsisRoom",
              "loneToggle",
            ] as const)
              for (const x of mf.honest[k]!)
                if (!m.honest[k]!.includes(x)) m.honest[k]!.push(`(full) ${x}`);
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await settle(page);
          }
          records.push({
            ...m,
            page: p.key,
            tabs,
            viewport: vp,
            file: `${name}.png`,
            full,
            pageOverflow: overflow,
          });
        };

        // The page as it opens, then in the state the README shows it.
        if (!p.prep && (await visibleTablists(page)).length) await capture(["top"]);
        if (p.prep) {
          await capture(["open"]);
          try {
            await p.prep(page);
          } catch (e) {
            notes.push(`prep failed: ${String(e).split("\n")[0]}`);
          }
        }

        // Depth first through the strips: each strip's tabs, and under each
        // tab the strips that are new there (second-level `sub` strips).
        const explore = async (path: string[], done: string[]) => {
          const lists = (await visibleTablists(page)).filter((l) => !done.includes(l));
          if (!lists.length) {
            if (!path.length) await capture([]);
            return;
          }
          for (const label of lists) {
            // A strip that went with the tab picked on a strip before it.
            if (!(await visibleTablists(page)).includes(label)) {
              notes.push(`strip gone before its walk: ${[...path, label].join(" > ")}`);
              continue;
            }
            const strip = page.getByRole("tablist", { name: label, exact: true }).first();
            const onStrip = strip.locator("[role=tab]:not([data-more-tab])");
            const tabs = await onStrip.evaluateAll((els) =>
              els.map((e) => ({
                name: (e.textContent ?? "").trim(),
                dead: e.getAttribute("aria-disabled") === "true",
                more: false,
                at: 0,
              })),
            );
            // The tabs behind the strip's "More" tab.
            const more = strip.locator("[data-more-tab]");
            if (await more.count()) {
              await more.click();
              const behind = await page.getByRole("menuitem").evaluateAll((els) =>
                els.map((e, at) => ({
                  name: (e.textContent ?? "").trim(),
                  dead: e.getAttribute("aria-disabled") === "true",
                  more: true,
                  at,
                })),
              );
              await page.keyboard.press("Escape");
              await expect(page.locator(".MuiMenu-root")).toHaveCount(0);
              tabs.push(...behind);
            }
            for (const t of tabs) tabsSeen.add(t.name);
            for (const [i, tab] of tabs.entries()) {
              if (tab.dead) {
                notes.push(`dead tab skipped: ${[...path, tab.name].join(" > ")}`);
                continue;
              }
              try {
                const onRow = onStrip.filter({
                  hasText: new RegExp(`^${tab.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
                });
                if (tab.name && (await onRow.count())) await onRow.first().click();
                // Behind "More" now (an earlier pick re-cut the strip), or
                // there from the start.
                else if (tab.more || (tab.name && (await more.count()))) {
                  await strip.locator("[data-more-tab]").click({ timeout: 10_000 });
                  // By name: a pick from "More" re-cuts the strip, so the
                  // menu's order shifts from one pick to the next.
                  await page
                    .getByRole("menuitem")
                    .filter({ hasText: tab.name })
                    .first()
                    .click({ timeout: 5_000 });
                  await expect(page.locator(".MuiMenu-root")).toHaveCount(0);
                } else await onStrip.nth(i).click({ timeout: 10_000 });
              } catch (e) {
                notes.push(
                  `tab not clickable: ${[...path, tab.name].join(" > ")}: ${String(e).split("\n")[0]}`,
                );
                continue;
              }
              await settle(page);
              // N. The tab just picked is the one the strip marks.
              const picked = await strip
                .locator("[role=tab][aria-selected=true]")
                .first()
                .textContent()
                .catch(() => null);
              if (tab.name && (picked ?? "").trim() !== tab.name)
                notes.push(`tab pick: clicked ${tab.name}, strip marks ${(picked ?? "").trim()}`);
              const next = [...path, tab.name || `tab${i}`];
              await capture(next);
              // Only the strips this tab brought: the ones beside it are walked at
              // their own level.
              await explore(next, [...done, ...lists]);
            }
            // Leave the strip on its first tab, as a visitor finds it: a
            // sub-strip's last pick (Enemies' "Tanky") must not leak into the
            // shots of its neighbours.
            const first = tabs.find((x) => !x.dead && !x.more);
            if (path.length && first && (await strip.count())) {
              const back = onStrip.filter({ hasText: first.name }).first();
              if (await back.isVisible().catch(() => false)) {
                await back.click().catch(() => undefined);
                await settle(page);
              }
            }
          }
        };
        try {
          await explore([], []);
          // A phone folds a page's pickers into one summary row that opens a
          // sheet: its choices count as the strip's tabs (D), and each choice
          // of its first group is shot as the strip's tabs are.
          const summaries = page.locator("[data-picker-summary]");
          for (let s = 0; s < (await summaries.count()); s++) {
            const sheet = page.locator(".MuiDrawer-root").last();
            const open = async () => {
              await summaries.nth(s).click();
              await expect(sheet.locator(".MuiToggleButton-root").first()).toBeVisible();
            };
            const close = async () => {
              await page.keyboard.press("Escape");
              await expect(page.locator(".MuiDrawer-root")).toHaveCount(0);
              // Escape hands the focus back to the summary as a KEYBOARD
              // focus: its focus ripple pulsates, and a capture caught it as
              // a band of colour over half the row. A shot is of the page at
              // rest: the focus leaves, and the ripple is waited out.
              await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
              await expect(page.locator("[data-picker-summary] .MuiTouchRipple-child")).toHaveCount(
                0,
              );
            };
            // A sheet of verbs (no picks) has nothing to walk through.
            await summaries.nth(s).click();
            await expect(sheet).toBeVisible();
            if ((await sheet.locator(".MuiToggleButton-root").count()) === 0) {
              await close();
              continue;
            }
            await expect(sheet.locator(".MuiToggleButton-root").first()).toBeVisible();
            const first = sheet.locator("[role=group]").first().locator(".MuiToggleButton-root");
            const names = await sheet
              .locator(".MuiToggleButton-root")
              .evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
            for (const n of names) tabsSeen.add(n);
            const own = await first.evaluateAll((els) =>
              els.map((e) => ({
                name: (e.textContent ?? "").trim(),
                on: e.getAttribute("aria-pressed") === "true",
              })),
            );
            await close();
            for (const o of own.filter((x) => !x.on)) {
              await open();
              await first.filter({ hasText: o.name }).first().click();
              await close();
              await settle(page);
              await capture(["pick", o.name]);
            }
            const back = own.find((x) => x.on);
            if (back && own.some((x) => !x.on)) {
              await open();
              await first.filter({ hasText: back.name }).first().click();
              await close();
              await settle(page);
            }
          }
          const last = await p.last?.(page);
          if (last) {
            await settle(page);
            await capture([last]);
          }
          if (p.states)
            try {
              await p.states(page, async (tabs) => {
                // A state is shot from the page's top, as it opens: its own
                // lists too (a step scrolled to for its menu).
                await page.locator("[data-page-body]").evaluate((el) => {
                  for (const e of [el, ...el.querySelectorAll("*")])
                    if (e.scrollTop > 0) e.scrollTop = 0;
                });
                await capture(tabs);
              });
            } catch (e) {
              notes.push(`prep failed: states: ${String(e).split("\n")[0]}`);
            }
          // UX_EXTRA=1: the named tabs once more, opened however the strip
          // offers them — on screen, by its scroll, or from its "More" tab.
          if (process.env.UX_EXTRA === "1")
            for (const name of EXTRA_TABS[p.key] ?? []) {
              const tab = page.getByRole("tab", { name, exact: true });
              if (await tab.count())
                // Today a tab past the strip's edge sits under its arrows.
                await tab.first().evaluate((el: HTMLElement) => el.click());
              else {
                await page.locator("[data-more-tab]").first().click();
                await page.getByRole("menuitem", { name, exact: true }).click();
                await expect(page.locator(".MuiMenu-root")).toHaveCount(0);
              }
              await settle(page);
              await capture(["x", name]);
            }
        } finally {
          writeMetrics();
        }
      });
    }
  });
}
