/**
 * EACH COLUMN SCROLLS ON ITS OWN (`docs/ui-rules.md`): on the Farm tab, a
 * board of lanes in a window too short for them, the wheel over one column
 * moves that column and no other; a column of one card scrolls inside that
 * card, its title row standing still; the page never scrolls; every column's
 * scroll comes back after a tab switch; one lane is one column, with no
 * scroller inside another. On the demo account.
 */
import { expect, test, type Page } from "./fixtures";
import { pageOverflow } from "./settle";
import { byArg, DEFAULT_RESPONSES, defaultConfigForTest, mockTauri, slow } from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoBoard,
  demoClock,
  demoFarm,
  demoHeroStats,
  demoKits,
} from "./demo-account";

async function boot(page: Page, late = false) {
  const farm = demoFarm();
  const config = defaultConfigForTest();
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  await demoClock(page);
  await mockTauri(page, {
    overrides: {
      app_version: "99.0.0",
      get_config: { ...config, about: { ...config.about, seen_version: "99.0.0" } },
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
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
      resource_ids: demoBoard().resources,
      ...farm,
      // The game's reads answer after the page is laid out, as a busy
      // bridge does: the Leveling card grows by its brew row then.
      ...(late
        ? { leveling_now: slow(farm.leveling_now, 2000), events_now: slow([], 2000) }
        : null),
    },
  });
  await page.goto("/");
}

async function bootFarm(page: Page, late = false) {
  await boot(page, late);
  await page.getByRole("button", { name: "Farm", exact: true }).click();
  await expect(page.getByText("Place and team", { exact: true })).toBeVisible();
}

/** Every column of the board: its scroll, whether it overflows, and the
 *  scroll of its lone card's body (-1: not alone). */
const columns = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-board-lane]")].map((l) => {
      const body = l.querySelector<HTMLElement>("[data-lone-body]");
      return {
        top: l.scrollTop,
        over: l.scrollHeight > l.clientHeight + 1,
        body: body ? body.scrollTop : -1,
        // A column of one card: the card is cut to the column (its body
        // scrolls), never overflowing it uncut where no bar reaches.
        cut: l.children.length !== 1 || l.firstElementChild!.scrollHeight <= l.clientHeight + 1,
        bodyOver: body ? body.scrollHeight > body.clientHeight + 1 : false,
        gutter: getComputedStyle(l).scrollbarGutter,
        lone: l.children.length === 1,
        // The column's own right edge less its card's, and the card's width.
        beside:
          l.getBoundingClientRect().right - l.firstElementChild!.getBoundingClientRect().right,
        width: l.firstElementChild!.getBoundingClientRect().width,
      };
    }),
  );

const tabs = (page: Page) => page.getByRole("tablist", { name: "Farm views" });

test("each column scrolls on its own; a lone card scrolls under its title", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 600 });
  await bootFarm(page);
  // Four columns side by side: two hold one card each that overflows, one
  // holds several. The column of several keeps its gutter, in the gap
  // beside it; a lone card's column keeps none beside its card, and every
  // card is as wide as the others.
  await expect.poll(async () => (await columns(page)).length).toBe(4);
  const cols = await columns(page);
  for (const c of cols) {
    expect(c.gutter).toBe(c.lone ? "auto" : "stable");
    expect(c.beside).toBeCloseTo(c.lone ? 0 : 10, 0);
    expect(c.width).toBeCloseTo(cols[0]!.width, 0);
  }
  const many = cols.findIndex((c) => c.over);
  const lone = cols.findIndex((c) => c.bodyOver);
  expect(many).toBeGreaterThanOrEqual(0);
  expect(lone).toBeGreaterThanOrEqual(0);
  // The page itself never scrolls.
  await expect.poll(() => pageOverflow(tabs(page))).toBeLessThanOrEqual(0);

  // The wheel over the column of several moves it alone.
  const lane = page.locator(`[data-board-lane="${many}"]`);
  const lr = (await lane.boundingBox())!;
  await page.mouse.move(lr.x + lr.width / 2, lr.y + lr.height / 2);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await columns(page))[many]!.top).toBeGreaterThan(0);
  for (const [i, c] of (await columns(page)).entries())
    if (i !== many) expect([c.top, Math.max(0, c.body)]).toEqual([0, 0]);

  // The wheel over the lone card scrolls its body; its title row and its
  // column stand still.
  const loneLane = page.locator(`[data-board-lane="${lone}"]`);
  const head = loneLane.locator("[data-card-head]").first();
  const before = await head.boundingBox();
  const br = (await loneLane.locator("[data-lone-body]").boundingBox())!;
  await page.mouse.move(br.x + br.width / 2, br.y + br.height / 2);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await columns(page))[lone]!.body).toBeGreaterThan(0);
  expect((await columns(page))[lone]!.top).toBe(0);
  expect(await head.boundingBox()).toEqual(before);
  await expect.poll(() => pageOverflow(tabs(page))).toBeLessThanOrEqual(0);

  // Every column's scroll comes back after a tab switch.
  const kept = await columns(page);
  await page.getByRole("tab", { name: "Food & brews", exact: true }).click();
  await expect(page.getByTestId("farm-by-rank")).toBeVisible();
  await page.getByRole("tab", { name: "Farm", exact: true }).click();
  await expect
    .poll(async () => (await columns(page)).map((c) => [c.top, c.body]))
    .toEqual(kept.map((c) => [c.top, c.body]));
});

test("one lane is one column, with no scroller inside another", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await bootFarm(page);
  await expect(page.locator("[data-board-key]").first()).toBeVisible();
  await expect(page.locator("[data-board-lane]")).toHaveCount(0);
  await expect(page.locator("[data-lone-body]")).toHaveCount(0);
  // What scrolls the cards is one box, with no other that scrolls around it.
  const nested = await page.evaluate(() => {
    const scrolls = (el: Element) =>
      /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1;
    const card = document.querySelector("[data-board-key]")!;
    let n = 0;
    for (let p = card.parentElement; p; p = p.parentElement) if (scrolls(p)) n++;
    return n;
  });
  expect(nested).toBe(1);
});

test("a card that grows after a late read still scrolls in its column", async ({ page }) => {
  // Short enough that the Leveling card, alone in its column, outgrows it
  // once the leveling read lands; its card is wrapped in a box of the page's.
  await page.setViewportSize({ width: 2560, height: 420 });
  await bootFarm(page, true);
  await expect(page.getByText(/Saves ≈/)).toHaveCount(1);
  const goals = page.locator("[data-board-lane]", { has: page.getByTestId("farm-goals") });
  await expect(goals.locator("[data-lone-body]")).toHaveCount(1);
  await expect
    .poll(async () => (await columns(page)).map((c) => c.cut))
    .toEqual([true, true, true, true]);
  const lane = Number(await goals.getAttribute("data-board-lane"));
  expect((await columns(page))[lane]!.bodyOver).toBe(true);
});

test("head to head: each column scrolls on its own, never the tab", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 700 });
  await boot(page);
  await page.getByRole("button", { name: "Arena stats", exact: true }).click();
  await page.getByRole("tab", { name: "Head to head", exact: true }).click();
  await expect(page.getByText("Teams that played", { exact: true })).toBeVisible();
  await expect.poll(async () => (await columns(page)).length).toBe(2);
  // The right column is the long one: it scrolls, the tab does not.
  await expect.poll(async () => (await columns(page))[1]!.over).toBe(true);
  expect((await columns(page)).every((c) => (c.lone || c.gutter === "stable") && c.cut)).toBe(true);
  const strip = page.getByRole("tab", { name: "Head to head", exact: true });
  await expect.poll(() => pageOverflow(strip)).toBeLessThanOrEqual(0);
  // No box around the columns scrolls.
  const around = await page.evaluate(() => {
    let n = 0;
    const lane = document.querySelector("[data-board-lane]")!;
    for (let p = lane.parentElement; p; p = p.parentElement)
      if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1)
        n++;
    return n;
  });
  expect(around).toBe(0);
  // The wheel over the right column moves it alone.
  const right = (await page.locator('[data-board-lane="1"]').boundingBox())!;
  await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await columns(page))[1]!.top).toBeGreaterThan(0);
  expect((await columns(page))[0]!.top).toBe(0);
});
