/**
 * EACH COLUMN SCROLLS ON ITS OWN, on every page and every tab
 * (`docs/ui-rules.md`): a page or tab with more than one column never
 * scrolls as a whole. Every page of the app (`survey-pages.ts`) is opened on
 * the demo account at two desktop sizes, and every tab of every strip is
 * walked, each strip's tabs under each tab of the strips before it (Arena
 * stats: each arena × each of its tabs). On each screen the columns that
 * stand side by side are found, and each is made longer: a tall block goes
 * into its last card. If a box that holds every column then scrolls further
 * (the page, the tab's box) and nothing inside the column took it, the page
 * scrolls as a whole for that column, and the screen fails. Growing a column
 * instead of reading today's overflow makes the check hold whatever the
 * account holds: the demo's short lists fit a big window anyway.
 *
 * What counts as a column: a box beside another, at least a card wide, that
 * holds a card (`Card`'s title row), or a tall framed box. A card that spans
 * every column above or below them makes the board one scroll (the rule's own
 * exception: Home's Resources, the Teams tab's Used at). The pages'
 * own column specs (`column-scroll.spec.ts`) pin the wheel and the kept scroll.
 *
 * On the same screens a column's bar room stands in the gap beside it, never
 * beside a lone card, and the cards of equal columns are equally wide.
 *
 * On the same screens every card's head is pinned (its card made tall and
 * scrolled up past its box's top), and nothing of the card may show above
 * it (`docs/ui-rules.md`, "The head stays, the content moves").
 *
 * On the same screens no scroll box reaches into what stands below it: only
 * the last box of its column runs into the page's gap ("A page's gaps").
 */
import { existsSync } from "node:fs";
import { expect, test, type Page } from "./fixtures";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import { boot, openNav, PAGES, settle, SFC_PAGE, visibleTablists } from "./survey-pages";

/** One screen's findings: each a column whose growth scrolls a shared box. */
function columnFindings(): string[] {
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  const scrolls = (el: Element) => /auto|scroll/.test(getComputedStyle(el).overflowY);
  const name = (el: Element) =>
    `${el.tagName.toLowerCase()}${el.hasAttribute("data-page-body") ? "[page-body]" : ""} "${(
      el.textContent ?? ""
    )
      .trim()
      .slice(0, 30)}"`;
  const off = (el: Element) =>
    el.closest('nav, [role="dialog"], [role="presentation"], [role="tooltip"], [role="menu"]');
  const holdsCard = (el: Element) =>
    el.matches("[data-card-head]") || el.querySelector("[data-card-head]") != null;
  const framed = (el: Element) =>
    el.matches(".MuiPaper-root") || el.querySelector(".MuiPaper-root") != null;
  const isColumn = (el: Element) => {
    if (!shown(el)) return false;
    const r = el.getBoundingClientRect();
    return (
      r.width >= 200 &&
      ((r.height >= 40 && holdsCard(el)) || (r.height >= 0.3 * innerHeight && framed(el)))
    );
  };
  /** The children of `box` that stand beside another one. */
  const columnsOf = (box: Element) => {
    const kids = [...box.children].filter(isColumn);
    const side = new Set<Element>();
    for (let i = 0; i < kids.length; i++)
      for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i]!.getBoundingClientRect();
        const b = kids[j]!.getBoundingClientRect();
        const apart = a.right <= b.left + 1 || b.right <= a.left + 1;
        const level = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 20;
        if (apart && level) side.add(kids[i]!).add(kids[j]!);
      }
    return [...side];
  };
  const range = (el: Element) => el.scrollHeight - el.clientHeight;
  /** The boxes of `boxes` whose scroll grows when `into` gets a tall block. */
  const grownBy = (into: Element, boxes: Element[]) => {
    const before = boxes.map(range);
    const block = document.createElement("div");
    block.style.cssText = "height: 3000px; min-height: 3000px; flex: none";
    into.appendChild(block);
    const grown = boxes.filter((b, k) => range(b) > before[k]! + 500);
    block.remove();
    return grown;
  };
  const found: string[] = [];
  const page = document.querySelector("[data-page-body]") ?? document.body;
  // A column that was handed no height: its cards cut to nothing.
  for (const lane of page.querySelectorAll("[data-board-lane]")) {
    const r = lane.getBoundingClientRect();
    if (r.width > 0 && r.height < 120 && lane.scrollHeight > r.height + 50)
      found.push(`${name(lane)} is cut to ${Math.round(r.height)}px`);
  }
  for (const box of page.querySelectorAll("*")) {
    if (off(box) || box.closest(".MuiPaper-root") || !shown(box)) continue;
    const columns = columnsOf(box);
    if (columns.length < 2) continue;
    const shared: Element[] = [];
    for (let p: Element | null = box; p; p = p.parentElement)
      if (p === document.scrollingElement || scrolls(p)) shared.push(p);
    const rects = columns.map((c) => c.getBoundingClientRect());
    const left = Math.min(...rects.map((r) => r.left));
    const right = Math.max(...rects.map((r) => r.right));
    const spanned = [...(shared[0] ?? document.body).querySelectorAll(".MuiPaper-root")].some(
      (card) => {
        if (box.contains(card) || !card.querySelector("[data-card-head]") || !shown(card))
          return false;
        const r = card.getBoundingClientRect();
        return r.left <= left + 2 && r.right >= right - 2;
      },
    );
    if (spanned) continue;
    for (const column of columns) {
      // A box of the column's own that takes a longer list: it scrolls there.
      // A fitted list (`FitScroll`) counts whatever it chose: it measures
      // again when what it holds grows, which a block put in here and taken
      // out at once never lets it see.
      if (column.querySelector("[data-fit]")) continue;
      const own = [column, ...column.querySelectorAll("*")].filter((e) => scrolls(e) && shown(e));
      if (own.some((e) => grownBy(e, [e]).length > 0)) continue;
      const heads = [...column.querySelectorAll("[data-card-head]")];
      const head = heads.at(-1) ?? column;
      const into = head.nextElementSibling ?? head.parentElement ?? column;
      const grown = grownBy(into, shared);
      if (grown.length)
        found.push(`${name(grown[0]!)} scrolls for ${name(column)} (${columns.length} columns)`);
    }
  }
  return [...new Set(found)];
}

/** One screen's columns whose bar room stands in the wrong place
 *  (`docs/ui-rules.md`, "Each column scrolls on its own"): a lone card's
 *  column keeps none beside its card, a column of several keeps it past its
 *  track (in the gap), so the cards of a row of equal columns are equally
 *  wide. */
function gutterFindings(): string[] {
  const found: string[] = [];
  const rows = new Map<Element, { grow: string; width: number; key: string }[]>();
  for (const lane of document.querySelectorAll<HTMLElement>("[data-board-lane]")) {
    const r = lane.getBoundingClientRect();
    const card = lane.firstElementChild;
    if (!r.width || !card || !lane.parentElement) continue;
    const c = card.getBoundingClientRect();
    const key = `lane ${lane.dataset.boardLane} "${(card.textContent ?? "").trim().slice(0, 30)}"`;
    if (lane.children.length === 1 && r.right - c.right > 0.5)
      found.push(`${key}: ${Math.round(r.right - c.right)}px beside its lone card`);
    const row = rows.get(lane.parentElement) ?? [];
    row.push({ grow: getComputedStyle(lane).flexGrow, width: c.width, key });
    rows.set(lane.parentElement, row);
  }
  for (const row of rows.values())
    for (const a of row)
      for (const b of row)
        if (a.grow === b.grow && a.width - b.width > 0.5)
          found.push(`${a.key} is ${Math.round(a.width - b.width)}px wider than ${b.key}`);
  return found;
}

/** One screen's pinned card heads with rows showing ABOVE them
 *  (`docs/ui-rules.md`, "The head stays"): each card is made tall (a block
 *  into its body), its scroll box scrolled until the card's top stands above
 *  the box's top, and whatever shows between the box's top and the pinned
 *  head must not be the card's own rows. */
function pinnedHeadFindings(): string[] {
  const found: string[] = [];
  const scrollerOf = (el: Element) => {
    for (let p = el.parentElement; p; p = p.parentElement)
      if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
    return null;
  };
  const page = document.querySelector("[data-page-body]") ?? document.body;
  for (const head of page.querySelectorAll<HTMLElement>("[data-card-head]")) {
    if (
      head.closest('nav, [role="dialog"], [role="presentation"], [role="tooltip"], [role="menu"]')
    )
      continue;
    const at = head.getBoundingClientRect();
    const card = head.parentElement;
    const body = head.nextElementSibling;
    const box = scrollerOf(head);
    if (!at.width || !at.height || !card || !body || !box) continue;
    const block = document.createElement("div");
    block.style.cssText = "height: 3000px; min-height: 3000px; flex: none";
    body.appendChild(block);
    const was = box.scrollTop;
    const top = box.getBoundingClientRect().top + box.clientTop;
    box.scrollTop += card.getBoundingClientRect().top - top + 200;
    const r = head.getBoundingClientRect();
    if (card.getBoundingClientRect().top < top - 1 && r.top - top > 1)
      for (const x of [r.left + 8, (r.left + r.right) / 2, r.right - 8]) {
        const hit = document.elementFromPoint(x, (top + r.top) / 2);
        if (hit && card.contains(hit) && !hit.contains(head)) {
          const title = (head.textContent ?? "").trim().slice(0, 30);
          const where = box.hasAttribute("data-page-body")
            ? "the page"
            : box.className.slice(0, 40);
          found.push(
            `rows show above the pinned head "${title}" in ${where} (${Math.round(r.top - top)}px)`,
          );
          break;
        }
      }
    block.remove();
    box.scrollTop = was;
  }
  return found;
}

/** One screen's scroll boxes that reach into what stands below them
 *  (`docs/ui-rules.md`, "A page's gaps"): a box at the page's foot runs into
 *  the gap under it (`SCROLL_END`), so in a box with a button or a card
 *  below it, the rows show through that. */
function reachFindings(): string[] {
  const found: string[] = [];
  const page = document.querySelector("[data-page-body]") ?? document.body;
  for (const box of page.querySelectorAll<HTMLElement>("*")) {
    const style = getComputedStyle(box);
    if (!/auto|scroll/.test(style.overflowY) || !(parseFloat(style.marginBottom) < 0)) continue;
    const r = box.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    for (let el: Element = box; el !== page && el.parentElement; el = el.parentElement)
      for (let next = el.nextElementSibling; next; next = next.nextElementSibling) {
        const n = next.getBoundingClientRect();
        const beside = n.left >= r.right - 1 || n.right <= r.left + 1;
        const at = getComputedStyle(next).position;
        if (!n.width || !n.height || beside || at === "absolute" || at === "fixed") continue;
        if (n.top > r.top && r.bottom - n.top > 1)
          found.push(
            `"${(box.textContent ?? "").trim().slice(0, 30)}" reaches ${Math.round(r.bottom - n.top)}px into "${(next.textContent ?? "").trim().slice(0, 30)}" below it`,
          );
      }
  }
  return found;
}

/** Every tab of the strips on screen, each strip's under each tab of the
 *  ones before it; `check` on every screen reached. */
async function walkTabs(
  page: Page,
  check: (path: string[]) => Promise<void>,
  path: string[] = [],
  above: string[] = [],
) {
  const strips = (await visibleTablists(page)).filter((l) => !above.includes(l));
  const label = strips[0];
  if (label === undefined) return;
  const strip = page.getByRole("tablist", { name: label, exact: true }).first();
  const names = await strip
    .locator("[role=tab]:not([data-more-tab])")
    .evaluateAll((els) =>
      els
        .filter((e) => e.getAttribute("aria-disabled") !== "true")
        .map((e) => (e.textContent ?? "").trim()),
    );
  const more = strip.locator("[data-more-tab]");
  if (await more.count()) {
    await more.click();
    names.push(
      ...(await page
        .getByRole("menuitem")
        .evaluateAll((els) =>
          els
            .filter((e) => e.getAttribute("aria-disabled") !== "true")
            .map((e) => (e.textContent ?? "").trim()),
        )),
    );
    await page.keyboard.press("Escape");
    await expect(page.locator(".MuiMenu-root")).toHaveCount(0);
  }
  for (const tab of names) {
    const onStrip = strip.locator("[role=tab]:not([data-more-tab])", { hasText: tab });
    if (await onStrip.count()) await onStrip.first().click();
    else {
      await strip.locator("[data-more-tab]").click();
      await page.getByRole("menuitem").filter({ hasText: tab }).first().click();
      await expect(page.locator(".MuiMenu-root")).toHaveCount(0);
    }
    await settle(page);
    await check([...path, tab]);
    await walkTabs(page, check, [...path, tab], [...above, label]);
  }
}

/** Pages beside the survey's: the Optimizer on a team, whose Team tab a
 *  lone champion leaves dead. */
const MORE_PAGES = [
  {
    key: "optimizer-team",
    view: "optimizer",
    nav: "Teams",
    prep: async (page: Page) => {
      await page.getByText("Demon Lord UNM").first().click();
      await page.getByRole("button", { name: "Optimize", exact: true }).click();
      await expect(page.locator('[data-view="optimizer"]')).toHaveCount(1);
    },
  },
];

/** Pages the rule does not hold for, each with its reason. */
const ALLOWED: Record<string, string> = {
  // The Shard Tracker's tiles stand in rows of equal height, and the rows
  // share the window's height: each altar shrinks to fit. Only when even the
  // smallest altars do not fit does the page scroll, as one, so that a row
  // stays a row.
  summons: "rows of equal tiles share the window's height; the page scrolls them as one",
};

const SIZES = [{ w: 1920, h: 1080 }];

for (const size of SIZES)
  test.describe(`${size.w}x${size.h}`, () => {
    test.use({ viewport: { width: size.w, height: size.h } });
    for (const p of [
      ...PAGES.map((x) => ({ ...x, view: x.key })),
      ...MORE_PAGES.map((x) => ({ ...x, boot: undefined, mocks: undefined, pre: undefined })),
    ])
      test(`each column scrolls on its own: ${p.key}`, async ({ page }) => {
        test.skip(p.key in ALLOWED, ALLOWED[p.key]);
        test.skip(
          p.key === "sfc" && !existsSync(SFC_PAGE),
          "the creator's app page is not built in this checkout (npm run dev:bridge builds it)",
        );
        test.setTimeout(PLAYWRIGHT_TIMEOUTS.uxSurvey);
        if (p.key === "sfc")
          await page.route("http://asset.localhost/**", (route) =>
            route.fulfill({ path: SFC_PAGE, contentType: "text/html" }),
          );
        await boot(page, p.boot ?? "plain", p.mocks);
        await p.pre?.(page);
        await openNav(page, p.nav);
        await expect(
          page.locator(`[data-view="${p.key === "optimizer-team" ? "teams" : p.view}"]`),
        ).toHaveCount(1, {
          timeout: 15_000,
        });
        await settle(page);
        const findings: string[] = [];
        const check = async (path: string[]) => {
          await settle(page);
          for (const f of [
            ...(await page.evaluate(columnFindings)),
            ...(await page.evaluate(gutterFindings)),
            ...(await page.evaluate(pinnedHeadFindings)),
            ...(await page.evaluate(reachFindings)),
          ])
            findings.push(`${[p.key, ...path].join(" > ")}: ${f}`);
        };
        await check([]);
        if (p.prep) {
          await p.prep(page);
          await settle(page);
          await check(["prep"]);
        }
        await walkTabs(page, check);
        if ("last" in p && p.last) {
          const last = await p.last(page);
          if (last) await check([last]);
        }
        if ("states" in p && p.states) await p.states(page, (tabs) => check(tabs));
        expect(findings).toEqual([]);
      });
  });
