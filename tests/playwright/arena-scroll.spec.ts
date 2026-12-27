/**
 * Arena stats scrolls under its tab strips, never as a whole page: a tall
 * card (Live Arena's Splits) scrolls its own rows under its head while the
 * column and the page stand still, and the wheel over it moves it. The
 * Champions table marks the best cell of a column instead of a card of
 * leaders. `ARENA_SHOTS=<dir>` also writes the proposal pictures.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { openPage, openViewTab } from "./nav";
import { layoutSettled, pageOverflow } from "./settle";
import { byArg, DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoArenaLog,
  demoBoard,
  demoGameHeroSearch,
  demoClock,
  demoStore,
} from "./demo-account";

/** The demo month played twice: once in Classic, once in Live Arena with
 *  one team, as a Live Arena account drafts — a long list of splits. */
function arenaLog(now: number) {
  const log = demoArenaLog(now);
  const classic = log.battles.filter((b) => b.kind === "classic");
  const team = classic[0]!.teams[0]!;
  // Two hours apart, so every two-hour split of the game day has battles,
  // whatever the clock reads.
  const live = classic.map((b, i) => ({
    ...b,
    id: `${b.id}-live`,
    kind: "live",
    teams: [team],
    atMs: now - (i + 1) * 2 * 3_600_000,
  }));
  return { ...log, battles: [...log.battles, ...live] };
}

/** The log with every Classic battle fielding four other champions of the
 *  roster in turn: a Champions table far longer than its room. The table
 *  reads who fought (the fight's own units), so those change with the team. */
function manyChampions(log: ReturnType<typeof arenaLog>) {
  const ids = DEMO_CHAMPIONS.map((c) => c.hero.id);
  return {
    ...log,
    battles: log.battles.map((b, i) => {
      if (b.kind !== "classic") return b;
      const champs = [0, 1, 2, 3].map((k) => ids[(i * 4 + k) % ids.length]!);
      const fights = b.fights.map((f) => {
        let k = 0;
        return {
          ...f,
          units: f.units.map((u) => (u.ally ? { ...u, typeId: champs[k++ % 4]! } : u)),
        };
      });
      return { ...b, teams: [{ ...b.teams[0]!, champs }], fights };
    }),
  };
}

async function boot(page: Page, many = false) {
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const now = await demoClock(page);
  await mockTauri(page, {
    overrides: {
      store_get: demoStore(),
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: now - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: demoBoard(),
      // The champions' names, as the game's index has them.
      hero_search: demoGameHeroSearch(),
      store_load_family: byArg("family", {
        arenaLog: many ? manyChampions(arenaLog(now)) : arenaLog(now),
        routines: null,
      }),
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  await openPage(page, "Arena stats");
}

/** A card by its title (its head may hold a search as well). */
const cardTitled = (page: Page, title: string) =>
  page.locator(".MuiPaper-root", {
    has: page.locator("[data-card-head]").getByText(title, { exact: true }),
  });

async function openLiveRecord(page: Page) {
  await openViewTab(page, "Live Arena");
  await openViewTab(page, "Record");
  await expect(cardTitled(page, "Splits")).toBeVisible();
}

test("a long Splits card scrolls its own rows, never the tab or the page", async ({ page }) => {
  // A short window: the splits run past it.
  await page.setViewportSize({ width: 1280, height: 560 });
  await boot(page);
  await openLiveRecord(page);
  const splits = cardTitled(page, "Splits");
  const rows = splits.locator("[data-fit]");
  // It fits its column and scrolls inside it.
  await expect(rows).toHaveAttribute("data-fit", "fit");
  await expect
    .poll(() => rows.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeGreaterThan(0);
  // Nothing around it scrolls: not the page, not the tab's columns.
  expect(await pageOverflow(page.getByRole("tablist").first())).toBe(0);
  const outer = () =>
    rows.evaluate((el) => {
      let n = 0;
      for (let p = el.parentElement; p; p = p.parentElement)
        if (/auto|scroll/.test(getComputedStyle(p).overflowY)) n += p.scrollHeight - p.clientHeight;
      return n;
    });
  expect(await outer()).toBe(0);
  // The wheel over the card moves its rows, and its head stays.
  const head = splits.locator("[data-card-head]");
  const headTop = (await head.boundingBox())!.y;
  const box = (await rows.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => rows.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect((await head.boundingBox())!.y).toBe(headTop);
});

test("Champions marks each column's best cell, with no Leaders card", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await boot(page);
  await openViewTab(page, "Classic");
  await openViewTab(page, "Champions");
  const table = cardTitled(page, "Your champions");
  await expect(table).toBeVisible();
  await expect(cardTitled(page, "Leaders")).toHaveCount(0);
  const marks = table.locator('[data-glyph="best"]');
  await expect(marks.first()).toBeVisible();
  // Its word is its name and its hover.
  await expect(marks.first()).toHaveAttribute("aria-label", "Best of this column");
  await marks.first().hover();
  await expect(page.getByRole("tooltip")).toContainText("Best of this column");
});

test("Defence shows its list without a line about gear", async ({ page }) => {
  await boot(page);
  await openViewTab(page, "Classic");
  await openViewTab(page, "Defence");
  await expect(page.getByText("The game keeps no gear for them.")).toHaveCount(0);
});

// The proposal pictures: Live Arena's Record and Classic's Champions at a
// large window, at size T (1095×1155 at 175%) and in a short window, where
// the splits run past it.
const SHOTS = process.env.ARENA_SHOTS;
for (const vp of [
  { id: "2560", width: 2560, height: 1440, dpr: 1 },
  { id: "T", width: 1095, height: 1155, dpr: 1.75 },
  { id: "short", width: 1366, height: 600, dpr: 1 },
]) {
  test(`pictures @${vp.id}`, async ({ browser }) => {
    test.skip(!SHOTS, "ARENA_SHOTS=<dir> writes the pictures");
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: vp.dpr,
    });
    const page = await ctx.newPage();
    await boot(page);
    await openLiveRecord(page);
    await layoutSettled(page);
    await page.screenshot({ path: `${SHOTS}/live-splits-${vp.id}.png` });
    await openViewTab(page, "Classic");
    await openViewTab(page, "Champions");
    await expect(cardTitled(page, "Your champions")).toBeVisible();
    await layoutSettled(page);
    await page.screenshot({ path: `${SHOTS}/champions-${vp.id}.png` });
    await ctx.close();
  });
}

// A lone card's list takes the room the window leaves: it scrolls only once
// its card reaches the page's gap at the foot, never with a blank band below.
for (const vp of [
  { width: 1470, height: 830, dpr: 1 },
  { width: 2560, height: 1440, dpr: 1 },
  { width: 1254, height: 665, dpr: 1.75 },
]) {
  test(`the Champions card grows to the window's foot @${vp.width}x${vp.height}`, async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: vp.dpr,
    });
    const page = await ctx.newPage();
    await boot(page, true);
    await openViewTab(page, "Classic");
    await openViewTab(page, "Champions");
    const card = cardTitled(page, "Your champions");
    const rows = card.locator("[data-fit]");
    await expect(rows).toHaveAttribute("data-fit", "fit");
    await layoutSettled(page);
    const m = await rows.evaluate((el) => {
      let host = el.parentElement!;
      while (!/auto|scroll/.test(getComputedStyle(host).overflowY)) host = host.parentElement!;
      // The board's room: the host's parent, which stops one page gap above
      // the window's edge; the host itself is only as tall as what it holds.
      const foot = host.parentElement!.getBoundingClientRect().bottom;
      return {
        scrolls: el.scrollHeight > el.clientHeight + 1,
        room: foot - el.closest(".MuiPaper-root")!.getBoundingClientRect().bottom,
        gap: window.innerHeight - foot,
      };
    });
    // A list that scrolls stands on the page's gap; one that fits leaves
    // room below its card and shows no bar.
    if (m.scrolls) expect(Math.abs(m.room), JSON.stringify(m)).toBeLessThanOrEqual(2);
    else expect(m.room, JSON.stringify(m)).toBeGreaterThanOrEqual(-1);
    await ctx.close();
  });
}

// A fitted list measures its room afresh each time, never from the height it
// gave itself: Arena stats' tab box is as tall as what it holds until the
// window stops it, so a list that read its own height back stayed short when
// the window grew, and at 175 % shrank a pixel a round, grew, and shrank again.
test.describe("at a fractional pixel ratio", () => {
  test.use({ deviceScaleFactor: 1.75 });
  test("the Champions table fills its room and holds still, the window shrunk and grown", async ({
    page,
  }) => {
    const size = { width: 1254, height: 665 };
    await page.setViewportSize(size);
    await boot(page, true);
    await openViewTab(page, "Classic");
    await openViewTab(page, "Champions");
    const rows = cardTitled(page, "Your champions").locator("[data-fit]");
    await expect(rows).toHaveAttribute("data-fit", "fit");
    await expect
      .poll(() => rows.evaluate((el) => el.scrollHeight - el.clientHeight))
      .toBeGreaterThan(0);
    await layoutSettled(page);
    /** The box's height on each of 30 frames. */
    const frames = () =>
      rows.evaluate(async (el) => {
        const seen: number[] = [];
        for (let i = 0; i < 30; i++) {
          seen.push(el.getBoundingClientRect().height);
          await new Promise(requestAnimationFrame);
        }
        return seen;
      });
    const first = await frames();
    expect(new Set(first).size, first.join(",")).toBe(1);
    await page.setViewportSize({ ...size, height: 450 });
    await layoutSettled(page);
    await page.setViewportSize(size);
    await layoutSettled(page);
    const back = await frames();
    expect(new Set(back).size, back.join(",")).toBe(1);
    expect(back[0]).toBe(first[0]);
  });
});
// A box sized in whole pixels over rows laid out in fractions cut its rows a
// hair short: a scrollbar over nothing to scroll, which `scrollHeight` (rounded
// as well) never shows. What its content reaches is read off the layout.
// Room to spare, and a window that cuts the list by less than a row. A third of
// the heights per test: every one lays the table out anew, and all of them in
// one test outran its budget on a busy machine.
const FIT_HEIGHTS = [665, 900, ...Array.from({ length: 21 }, (_, i) => 525 + i)];
const FIT_PARTS = [0, 1, 2].map((part) => FIT_HEIGHTS.filter((_, i) => i % 3 === part));
for (const dpr of [1, 1.25, 1.5, 1.75]) {
  test.describe(`at a pixel ratio of ${dpr}`, () => {
    test.use({ deviceScaleFactor: dpr });
    for (const [part, heights] of FIT_PARTS.entries()) {
      test(`the Champions table shows no scrollbar where its rows fit, and scrolls to its last where they do not (${part + 1} of ${FIT_PARTS.length})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1254, height: 665 });
        await boot(page);
        await openViewTab(page, "Classic");
        await openViewTab(page, "Champions");
        const rows = cardTitled(page, "Your champions").locator("[data-fit]");
        await expect(rows).toHaveAttribute("data-fit", "fit");
        /** How far the rows reach past the box's bottom (padding included),
         *  and how far the last row does once it is scrolled to the end. */
        const past = () =>
          rows.evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const end = range.getBoundingClientRect().bottom;
            const pad = parseFloat(getComputedStyle(el).paddingBottom);
            el.scrollTop = el.scrollHeight;
            const box = el.getBoundingClientRect().bottom;
            const last = range.getBoundingClientRect().bottom - box;
            el.scrollTop = 0;
            return { rows: end + pad - box, last };
          });
        for (const height of heights) {
          await page.setViewportSize({ width: 1254, height });
          await layoutSettled(page);
          const p = await past();
          const scrolls = await rows.evaluate((el) => el.scrollHeight > el.clientHeight);
          if (scrolls) expect(p.last, `height ${height}`).toBeLessThanOrEqual(0);
          else expect(p.rows, `height ${height}`).toBeLessThanOrEqual(0);
        }
      });
    }
  });
}
