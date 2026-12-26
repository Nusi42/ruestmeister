/**
 * THE PAGE'S GAPS (`docs/ui-rules.md`, "A page's gaps"): a page keeps one gap
 * from the window's edge at its top AND at its bottom.
 *
 * Per page, per tab the page shows (every Optimizer tab among them), at
 * three window sizes, on the demo account:
 *   (a) a scroll area that runs to the window's bottom edge, scrolled to its
 *       end, shows the gap between its last content and its visible bottom;
 *       a scroll area of the page itself (not in a card) runs to the edge,
 *       and nothing cuts one off below;
 *   (b) a scroll area scrolls only for content that does not fit it: the end
 *       gap never adds a scrollbar (scrolling, it overflows by more than the
 *       gap — content that does not fit the room above the gap but fits the
 *       window lets the gap give way instead);
 *   (c) a card outside a scrolling area ends one gap above the window edge,
 *       or further up; closer only where the card is that tall itself (the
 *       gap gave way), never by taking what is left.
 * The gap is the page body's top padding (`CONTROLS.pad.page`).
 *
 * `PAGE_GAPS=1` prints every measure (`GAP|` lines) instead of only failing.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "./fixtures";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import { layoutSettled } from "./settle";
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
  DEMO_TEAM,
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

const PRINT = process.env.PAGE_GAPS === "1";
const APP_VERSION = /^version = "([^"-]+)/m.exec(readFileSync("Cargo.toml", "utf8"))![1]!;

const SIZES = [
  { width: 1280, height: 800 },
  { width: 1600, height: 900 },
  { width: 2560, height: 1440 },
];

/** [page id, the nav button's name]. The Sellfile Creator is another app's
 *  frame and is left out. */
const PAGES: [string, string][] = [
  ["home", "Home"],
  ["battle", "Battle"],
  ["routine", "Routine"],
  ["farm", "Farm"],
  ["summons", "Shard Tracker"],
  ["arena", "Arena stats"],
  ["champions", "Champions"],
  ["gear", "Gear"],
  ["relics", "Relics"],
  ["optimizer", "Optimizer"],
  ["index", "Index"],
  ["places", "Places"],
  ["teams", "Teams"],
  ["settings", "Settings"],
];

/** The Farm's Runs tab with more runs than its list shows, the first with a
 *  log longer than its card: both scroll inside their cards. */
function farmRuns() {
  const run = (i: number) => ({
    id: `run${i}`,
    startedMs: Date.now() - (i + 1) * 3_600_000,
    endedMs: Date.now() - i * 3_600_000,
    ending: "done",
    why: null,
    silver: { start: 1_000_000, end: 1_050_000 },
    log: Array.from({ length: 60 }, () => ({
      atMs: Date.now(),
      k: "swap",
      out: [1],
      in: [],
      who: [],
    })),
    farms: [
      {
        farmId: "f1",
        name: `Run ${i + 1}`,
        battles: 9,
        won: 9,
        energy: 72,
        end: "rule",
        rule: { kind: "battles", count: 9 },
        short: null,
        missing: [],
        rankUpsWaiting: 0,
        spent: [],
      },
    ],
  });
  return { list: Array.from({ length: 40 }, (_, i) => run(i)) };
}

async function boot(page: Page) {
  const farm = demoFarm();
  const family = farm.store_load_family as unknown as { values: Record<string, unknown> };
  await demoClock(page);
  const config = defaultConfigForTest();
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      app_version: APP_VERSION,
      get_config: { ...config, about: { ...config.about, seen_version: APP_VERSION } },
      store_get: {
        ...farm.store_get,
        teams: demoTeams(),
        ui: { lastChampionId: DEMO_TEAM_IDS[0]!, lastTeamId: DEMO_TEAM[0]! },
      },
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
      store_load_family: byArg("family", { ...family.values, farmRuns: farmRuns() }),
      ...demoBattle(),
    },
  });
  await page.goto("/");
  await expect(page.getByRole("navigation")).toBeVisible();
}

/** The Optimizer's Results: one finished run for the first team member. */
async function finishRun(page: Page) {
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

type Gaps = {
  gap: number;
  /** Each scroll area that scrolls, the page body's own included. */
  scrollers: {
    what: string;
    body: boolean;
    atEdge: boolean;
    short: boolean;
    /** What cuts it off below, if anything does. */
    clipped: string | null;
    over: number;
    endGap: number;
  }[];
  /** Each card outside a scrolling area that ends within three gaps of the
   *  edge; `own`: where it ends held to its own height. */
  cards: { what: string; gap: number; own: number; scrolls: boolean }[];
  /** Each scroll area inside a card: `pad`, the card's bottom padding (the
   *  gap its body starts with); `last`, nothing of the card below it;
   *  `reach`, from its visible bottom to the card's frame; `end`, from what
   *  it holds, scrolled to the end, to the card's frame. */
  inCards: {
    what: string;
    card: string;
    last: boolean;
    pad: number;
    reach: number;
    end: number;
    over: number;
  }[];
};

/** The page's gaps as rendered (each scroller scrolled to its end, then back). */
function measure(page: Page): Promise<Gaps> {
  return page.evaluate(() => {
    const body = document.querySelector<HTMLElement>("[data-page-body]")!;
    const edge = body.getBoundingClientRect().bottom;
    const gap = parseFloat(getComputedStyle(body).paddingTop);
    const pageEnd = getComputedStyle(body).getPropertyValue("--rm-end");
    const name = (el: Element) => {
      const tid = el.getAttribute("data-testid");
      const cls = [...el.classList].find((c) => c.startsWith("Mui")) ?? "";
      return `${el.tagName.toLowerCase()}${tid ? `[${tid}]` : ""}${cls ? `.${cls}` : ""}:${(el.textContent ?? "").trim().slice(0, 30)}`;
    };
    const shown = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.width > 0 && el.checkVisibility({ visibilityProperty: true });
    };
    const scrolls = (el: HTMLElement) =>
      /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight;
    const clips = (el: Element) => {
      const s = getComputedStyle(el);
      return s.overflowY !== "visible" || s.overflowX !== "visible";
    };
    /** The lowest bottom of what `root` holds; a clipping box counts by its
     *  own box, not by what it hides. */
    const contentBottom = (root: Element): number => {
      let low = -Infinity;
      for (const child of root.children) {
        const el = child as HTMLElement;
        if (getComputedStyle(el).display === "none") continue;
        if (!shown(el)) {
          low = Math.max(low, contentBottom(el));
          continue;
        }
        const pos = getComputedStyle(el).position;
        if (pos === "fixed") continue;
        // A box that draws nothing (no frame, no fill) ends where what it
        // holds does: its padding is room, not content.
        const s = getComputedStyle(el);
        const drawn =
          parseFloat(s.borderBottomWidth) > 0 ||
          s.backgroundColor !== "rgba(0, 0, 0, 0)" ||
          s.backgroundImage !== "none";
        low = Math.max(
          low,
          el.getBoundingClientRect().bottom - (drawn ? 0 : parseFloat(s.paddingBottom)),
        );
        if (!clips(el)) low = Math.max(low, contentBottom(el));
      }
      return low;
    };
    const all = [...body.querySelectorAll<HTMLElement>("*")].filter(shown);
    /** The lowest an ancestor up to the body lets `el` show. */
    const clipper = (el: HTMLElement) => {
      const bottom = el.getBoundingClientRect().bottom;
      for (let p = el.parentElement; p && p !== body.parentElement; p = p.parentElement) {
        if (!clips(p)) continue;
        // A box that scrolls shows what it holds down to its scroll end;
        // whether IT is cut off is its own measure.
        const r = p.getBoundingClientRect();
        if (scrolls(p))
          return bottom > r.top + p.clientTop + p.scrollHeight - p.scrollTop + 1 ? name(p) : null;
        if (bottom > r.bottom + 1) return name(p);
      }
      return null;
    };
    const scrollers = [body, ...all].filter((el) => scrolls(el));
    /** A card: a Paper, or a box framed on all four sides (the moves card). */
    const framed = (el: Element) => {
      const s = getComputedStyle(el);
      return ["Top", "Right", "Bottom", "Left"].every(
        (side) => parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0,
      );
    };
    const isCard = (el: Element) => el.classList.contains("MuiPaper-root") || framed(el);
    const cardOf = (el: HTMLElement) => {
      for (let p = el.parentElement; p && p !== body; p = p.parentElement) if (isCard(p)) return p;
      return null;
    };
    /** Nothing of `card` below `el`: each box on the way is its holder's
     *  last shown child. */
    const lastIn = (el: HTMLElement, card: HTMLElement) => {
      for (let p: HTMLElement = el; p !== card; p = p.parentElement!) {
        const after = [...p.parentElement!.children].slice(
          [...p.parentElement!.children].indexOf(p) + 1,
        );
        if (
          after.some((a) => shown(a as HTMLElement) && getComputedStyle(a).position !== "absolute")
        )
          return false;
      }
      return true;
    };
    const inCards = scrollers
      .filter((el) => el !== body)
      .flatMap((el) => {
        const card = cardOf(el);
        // A frame round a scroll box that clips it (`FRAMED_SCROLL_HOST`, a
        // table) is the box's own edge, not a card with a body.
        if (!card || clips(card)) return [];
        const cs = getComputedStyle(card);
        const inner = card.getBoundingClientRect().bottom - parseFloat(cs.borderBottomWidth);
        const r = el.getBoundingClientRect();
        const was = el.scrollTop;
        el.scrollTop = el.scrollHeight;
        // What it holds: its children's boxes, their own room included.
        const end = Math.round(
          inner -
            Math.max(
              ...[...el.children].map(
                (c) =>
                  c.getBoundingClientRect().bottom + parseFloat(getComputedStyle(c).marginBottom),
              ),
            ),
        );
        el.scrollTop = was;
        return [
          {
            what: name(el),
            card: name(card),
            last: lastIn(el, card),
            // A card alone in its column moves its bottom padding into its
            // body, so what scrolls ends with it (`Card`, `data-lone-body`).
            pad: el.hasAttribute("data-lone-body")
              ? parseFloat(getComputedStyle(el).paddingBottom)
              : parseFloat(cs.paddingBottom),
            reach: Math.round(inner - (r.top + el.clientTop + el.clientHeight)),
            end,
            over: el.scrollHeight - el.clientHeight,
          },
        ];
      });
    const out = scrollers.map((el) => {
      const was = el.scrollTop;
      el.scrollTop = el.scrollHeight;
      const r = el.getBoundingClientRect();
      const visibleBottom = r.top + el.clientTop + el.clientHeight;
      const endGap = Math.round(visibleBottom - contentBottom(el));
      el.scrollTop = was;
      return {
        what: name(el),
        body: el === body,
        atEdge: Math.abs(r.bottom - edge) <= 1,
        // A scroll box of the page itself (not in a card) that stops at the
        // gap instead of running into it.
        short:
          el !== body &&
          !cardOf(el) &&
          getComputedStyle(el).getPropertyValue("--rm-end") === pageEnd &&
          Math.abs(edge - gap - r.bottom) <= 1,
        clipped: clipper(el),
        over: el.scrollHeight - el.clientHeight,
        endGap,
      };
    });
    /** A card in a box that could scroll but does not (a rail, the page):
     *  with every box on its way there held to its own height, how far the
     *  card then ends above the edge — a card that only reaches into the gap
     *  by taking what is left ends higher; one that is that tall itself
     *  (the gap gave way so nothing scrolls) does not. */
    const ownGap = (el: HTMLElement) => {
      const held: HTMLElement[] = [];
      for (let p: HTMLElement | null = el; p && p !== body; p = p.parentElement) {
        const parent = p.parentElement;
        if (!parent || !/column/.test(getComputedStyle(parent).flexDirection)) continue;
        if (getComputedStyle(parent).display.includes("flex")) {
          p.style.setProperty("flex-grow", "0", "important");
          held.push(p);
        }
      }
      const g = edge - el.getBoundingClientRect().bottom;
      for (const p of held) p.style.removeProperty("flex-grow");
      return Math.round(g);
    };
    const cards = all
      .filter((el) => isCard(el) && el.getBoundingClientRect().height > 3 * gap)
      .filter((el) => {
        for (let p = el.parentElement; p && p !== body.parentElement; p = p.parentElement)
          if (scrolls(p)) return false;
        return true;
      })
      .map((el) => {
        const g = Math.round(edge - el.getBoundingClientRect().bottom);
        return {
          what: name(el),
          gap: g,
          own: g < gap - 1 ? ownGap(el) : g,
          scrolls: scrollers.some((s) => s !== el && el.contains(s)),
        };
      })
      .filter((c) => c.gap < 3 * gap);
    return { gap, scrollers: out, cards, inCards };
  });
}

async function check(page: Page, where: string) {
  await layoutSettled(page);
  const g = await measure(page);
  if (PRINT) console.log(`GAP|${where}|${JSON.stringify(g)}`);
  for (const s of g.scrollers) {
    expect.soft(s.clipped, `${where}: ${s.what} is cut off below`).toBeNull();
    expect.soft(s.short, `${where}: ${s.what} stops at the gap`).toBe(false);
    if (!s.atEdge) continue;
    expect
      .soft(Math.abs(s.endGap - g.gap), `${where}: end gap of ${s.what}`)
      .toBeLessThanOrEqual(1);
    expect.soft(s.over, `${where}: ${s.what} scrolls only for its gap`).toBeGreaterThan(g.gap);
  }
  for (const s of g.inCards) {
    if (!s.last) continue;
    // The card's body is a scroll area: it runs to the card's frame, and
    // ends with the gap it starts with (the card's padding), seen at the end.
    expect
      .soft(Math.abs(s.reach), `${where}: ${s.what} stops short of its card's frame`)
      .toBeLessThanOrEqual(1);
    expect.soft(Math.abs(s.end - s.pad), `${where}: end gap of ${s.what}`).toBeLessThanOrEqual(1);
    expect.soft(s.over, `${where}: ${s.what} scrolls only for its gap`).toBeGreaterThan(s.pad);
  }
  for (const c of g.cards) {
    expect.soft(c.gap, `${where}: ${c.what} ends below the edge`).toBeGreaterThanOrEqual(0);
    // A card whose body scrolls took what was left: it keeps the gap.
    if (c.scrolls)
      expect
        .soft(c.gap, `${where}: ${c.what} scrolls and takes the gap`)
        .toBeGreaterThanOrEqual(g.gap - 1);
    // Closer than the gap only where the card is that tall itself.
    else if (c.gap < g.gap - 1)
      expect.soft(c.own, `${where}: ${c.what} takes the gap under it`).toBe(c.gap);
  }
}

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

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size, colorScheme: "dark", reducedMotion: "reduce" });
    for (const [id, navName] of PAGES) {
      test(`page gaps: ${id}`, async ({ page }) => {
        test.setTimeout(PLAYWRIGHT_TIMEOUTS.testLong);
        await boot(page);
        await page
          .getByRole("navigation")
          .getByRole("button", { name: navName, exact: true })
          .click();
        if (id === "optimizer") await finishRun(page);
        await check(page, `${size.width}|${id}|(open)`);
        const visited: string[] = [];
        for (let guard = 0; guard < 16; guard++) {
          const next = (await tabNames(page)).find((n) => !visited.includes(n));
          if (!next) break;
          visited.push(next);
          const tab = page
            .locator("[data-page-body]")
            .getByRole("tab", { name: next, exact: true })
            .first();
          if ((await tab.getAttribute("aria-selected")) === "true") continue;
          await tab.click();
          await check(page, `${size.width}|${id}|${next}`);
        }
      });
    }
  });
}

/** Shrinks what `box` scrolls (through its part `part`) to half a gap short
 *  of fitting the window, then grows it back; returns how far the box then
 *  scrolls, and the end gap once grown again. */
async function shrinkAndGrow(page: Page, box: string, part: string) {
  const over = () => page.locator(box).evaluate((el) => el.scrollHeight - el.clientHeight);
  const gap = await page
    .locator("[data-page-body]")
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
  const before = await over();
  expect(before, "the box scrolls to begin with").toBeGreaterThan(gap);
  await page.locator(box).evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  // Natural overflow is `before - gap`: take that and half a gap more.
  await page.locator(part).evaluate(
    (el, cut) => {
      const h = el.getBoundingClientRect().height;
      Object.assign((el as HTMLElement).style, { height: `${h - cut}px`, overflow: "hidden" });
    },
    before - gap + gap / 2,
  );
  await expect.poll(over, { message: "fits again: no scroll for the gap" }).toBe(0);
  await page.locator(part).evaluate((el) => {
    Object.assign((el as HTMLElement).style, { height: "", overflow: "" });
  });
  await expect.poll(over, { message: "scrolls again, with its gap" }).toBe(before);
}

test.describe("content that shrinks", () => {
  test.use({
    viewport: { width: 1600, height: 900 },
    colorScheme: "dark",
    reducedMotion: "reduce",
  });

  test("a scroll box stops scrolling as soon as it fits again", async ({ page }) => {
    await boot(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Optimizer", exact: true })
      .click();
    await page.locator("[data-page-body]").getByRole("tab", { name: "Stats", exact: true }).click();
    await layoutSettled(page);
    // Its tallest card: what makes the tab scroll.
    await page.locator("[data-hero]").evaluate((box) => {
      const cards = [...box.querySelectorAll(".MuiPaper-root")];
      const tallest = cards.reduce((a, b) =>
        b.getBoundingClientRect().height > a.getBoundingClientRect().height ? b : a,
      );
      tallest.setAttribute("data-shrink", "");
    });
    await shrinkAndGrow(page, "[data-hero]", "[data-shrink]");
  });

  test("a page that spills stops scrolling as soon as it fits again", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Shard Tracker", exact: true })
      .click();
    await expect(page.locator('[data-testid^="summons-card-"]').first()).toBeVisible();
    await layoutSettled(page);
    await shrinkAndGrow(
      page,
      "[data-page-body]",
      '[data-testid="summons-page"] > .MuiStack-root > :last-child',
    );
  });
});
