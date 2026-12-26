/**
 * The Settings screen's tabs and the cards on each: as many columns as the
 * window fits, one when narrow, and each card owning a single subject.
 */
import { expect, type Page, test } from "./fixtures";
import { layoutSettled } from "./settle";
import { mockTauri } from "./tauri-mock";

/** Every tab with its cards, in the order they are declared. */
const TABS = {
  App: [
    "Game & start",
    "Updates",
    "Language & appearance",
    "Game connection",
    "Backup",
    "Agent access",
  ],
  Features: ["Sellfile Creator", "Optimizer runs", "Battles"],
  "Battle AI": ["Enemies", "Best move", "Best move: fastest win", "Arena", "Champion stats"],
  "Lists & views": ["Champion lists", "Gear lists", "Tags"],
};
type Tab = keyof typeof TABS;
const ALL_TABS = Object.keys(TABS) as Tab[];

async function openSettings(page: Page) {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Settings" }).click();
}

/** Shows a tab, and waits until its cards stand where they stay. */
async function openTab(page: Page, tab: Tab) {
  await page.getByRole("tab", { name: tab, exact: true }).click();
  await expect(page.getByText(TABS[tab][0]!, { exact: true })).toBeVisible();
  await layoutSettled(page);
}

/** Every card on screen, read once: its title, its column (x rounded, so a
 *  pixel of rounding is not a column of its own), its top and bottom. Cards
 *  only — a Paper nested inside one (a menu, a plate) is not a column entry
 *  and would report a bogus column of its own. */
async function cardBoxes(page: Page) {
  await layoutSettled(page);
  return page.locator(".MuiPaper-root").evaluateAll((els) =>
    els
      .filter((e) => e.querySelector(".MuiTypography-overline"))
      .map((e) => {
        const r = e.getBoundingClientRect();
        // A card alone in its column is cut to it and scrolls its body: it
        // counts as tall as what it holds.
        const body = e.querySelector<HTMLElement>("[data-lone-body]");
        const cut = body ? body.scrollHeight - body.clientHeight : 0;
        return {
          title: e.querySelector(".MuiTypography-overline")!.textContent?.trim() ?? "?",
          x: Math.round(r.x / 10) * 10,
          y: r.y,
          bottom: r.bottom + cut,
        };
      }),
  );
}

/** Card titles grouped into visual COLUMNS, left to right and top to bottom
 *  within each. */
async function cardColumns(page: Page) {
  const cols = new Map<number, { title: string; y: number }[]>();
  for (const b of await cardBoxes(page)) cols.set(b.x, [...(cols.get(b.x) ?? []), b]);
  return [...cols.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, items]) => items.sort((a, b) => a.y - b.y).map((i) => i.title));
}

/** The shortest the cards can stand in `columns` columns, `gap` apart: every
 *  way to deal them out is tried. */
function shortest(heights: number[], columns: number, gap: number): number {
  let best = Infinity;
  const deal = (i: number, tally: number[]) => {
    if (i === heights.length) best = Math.min(best, Math.max(...tally) - gap);
    else
      tally.forEach((_, at) =>
        deal(
          i + 1,
          tally.map((h, k) => (k === at ? h + heights[i]! + gap : h)),
        ),
      );
  };
  deal(
    0,
    Array.from({ length: columns }, () => 0),
  );
  return best;
}

/** Rounding of the measured boxes, a pixel or so per card. */
const ROUNDING = 6;
/** What stands between two cards of a column (px). */
const CARD_GAP = 12;

test("each tab holds its cards, read down a column in their order", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 750 });
  await openSettings(page);
  for (const tab of ALL_TABS) {
    await openTab(page, tab);
    const cols = await cardColumns(page);
    expect(cols).toHaveLength(2);
    // A card goes to whichever column keeps the page shortest, so which
    // column holds it follows from the heights; the order within one does not.
    expect(cols.flat().sort()).toEqual([...TABS[tab]].sort());
    for (const col of cols) expect(col).toEqual(TABS[tab].filter((c) => col.includes(c)));
  }
});

/**
 * The POINT of the columns, asserted as geometry: no hole under a short card
 * beside a tall one. A grid locked to rows, which hangs one there, is taller
 * than the shortest way to deal the cards out.
 */
for (const width of [1100, 1600, 1920]) {
  test(`every tab is as short as its cards allow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSettings(page);
    for (const tab of ALL_TABS) {
      await openTab(page, tab);
      const cards = await cardBoxes(page);
      const columns = new Set(cards.map((c) => c.x)).size;
      expect(columns).toBeGreaterThan(1);
      const top = Math.min(...cards.map((c) => c.y));
      const height = Math.max(...cards.map((c) => c.bottom)) - top;
      const least = shortest(
        cards.map((c) => c.bottom - c.y),
        columns,
        CARD_GAP,
      );
      expect(height, tab).toBeLessThanOrEqual(least + ROUNDING);
    }
  });
}

test("a narrow window drops to one column instead of squeezing", async ({ page }) => {
  // The app's own minimum width (tauri.conf.json).
  await page.setViewportSize({ width: 860, height: 750 });
  await openSettings(page);
  for (const tab of ALL_TABS) {
    await openTab(page, tab);
    expect(await cardColumns(page), tab).toHaveLength(1);
  }
});

test("the creator port lives with the creator, not with the bridge", async ({ page }) => {
  await openSettings(page);
  await openTab(page, "Features");

  // One card, one subject: the feed port belongs to the creator's card.
  const creator = page.locator(".MuiPaper-root").filter({ hasText: "Sellfile Creator" });
  await expect(creator.getByText("Feed port")).toBeVisible();
  await openTab(page, "App");
  const connection = page.locator(".MuiPaper-root").filter({ hasText: "Game connection" });
  await expect(connection.getByText("Connection port")).toBeVisible();
  await expect(connection.getByText("Feed port")).toHaveCount(0);
  await expect(connection.getByText(/Replay|battles/)).toHaveCount(0);
});

/**
 * Controls that hang outside their card, at any window width.
 *
 * A control inside a SCROLLER does not count: wide content owning its own
 * horizontal scrollbar is the house rule's answer, not a violation, and such a
 * control is legitimately off-screen until scrolled to (Settings → Common
 * targets, whose table is as wide as its targets need). What this still
 * catches is the real defect — a control that pushes its card wider than the
 * grid cell, with nothing to scroll it back.
 */
async function overflowingControls(page: Page) {
  await layoutSettled(page);
  return page.evaluate(() => {
    const bad: string[] = [];
    const scrolls = (el: Element, card: Element) => {
      for (let n: Element | null = el; n && n !== card; n = n.parentElement) {
        if (getComputedStyle(n).overflowX === "auto") return true;
      }
      return false;
    };
    for (const card of document.querySelectorAll(".MuiPaper-root")) {
      const title = card.querySelector(".MuiTypography-overline")?.textContent?.trim() ?? "?";
      const cr = card.getBoundingClientRect();
      for (const el of card.querySelectorAll(
        ".MuiToggleButtonGroup-root, .MuiFormControl-root, .MuiButtonBase-root",
      )) {
        if (scrolls(el, card)) continue;
        const r = el.getBoundingClientRect();
        // 16px is the card's own padding.
        if (r.right > cr.right - 16 + 0.5)
          bad.push(`${title} by ${Math.round(r.right - cr.right + 16)}px`);
      }
    }
    return [...new Set(bad)];
  });
}

// The band where the grid still shows two columns but each one is narrow is
// exactly where a wide control used to hang outside its card ("Reserve")
// — so the sweep has to cover it, not just the ends.
for (const width of [1400, 1100, 1000, 950, 900, 860, 800, 760]) {
  test(`no control hangs outside its card at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSettings(page);
    for (const tab of ALL_TABS) {
      await openTab(page, tab);
      expect(await overflowingControls(page), tab).toEqual([]);
    }
  });
}

/** Field rows whose control sits under its label, and toggle groups of up to
 *  three that wrapped (four may: "Numbers" in a narrow column). */
const brokenRows = (page: Page) =>
  page.evaluate(() => {
    const stacked: string[] = [];
    for (const card of document.querySelectorAll(".MuiPaper-root")) {
      const title = card.querySelector(".MuiTypography-overline")?.textContent?.trim() ?? "?";
      for (const el of card.querySelectorAll("*")) {
        if (getComputedStyle(el).display !== "grid" || el.children.length !== 2) continue;
        const label = el.children[0].getBoundingClientRect();
        const ctrl = el.children[1].getBoundingClientRect();
        // Beside, not below: the control's top is within the label's line.
        if (ctrl.top >= label.bottom - 1) stacked.push(`${title}: control under label`);
      }
    }
    // A toggle group whose buttons land on more than one row has wrapped.
    const wrapped = [...document.querySelectorAll(".MuiToggleButtonGroup-root")]
      .filter((g) => g.querySelectorAll("button").length <= 3)
      .filter((g) => {
        const tops = new Set(
          [...g.querySelectorAll("button")].map((b) => Math.round(b.getBoundingClientRect().top)),
        );
        return tops.size > 1;
      })
      .map((g) => `${g.textContent?.trim().slice(0, 30)}: wrapped`);
    return [...new Set([...stacked, ...wrapped])];
  });

/**
 * A FieldRow is a LABEL BESIDE ITS CONTROL, at every width. Two ways it has
 * broken: an invalid `grid-template-columns` (an `fr` inside `min()`) that the
 * browser drops, collapsing the row to one column so the control sits UNDER
 * its label; and a label column so wide that the control side could not hold a
 * three-button group on one line (both user reports).
 */
for (const width of [2200, 1800, 1400, 1100, 950, 860]) {
  test(`label sits beside its control, triples on one line, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSettings(page);
    for (const tab of ALL_TABS) {
      await openTab(page, tab);
      expect(await brokenRows(page), tab).toEqual([]);
    }
  });
}
test("a number and its unit share one line", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await openSettings(page);
  // The card's own HEADING, exactly — the card also says "Backup folder" and
  // "No backups yet.", so a loose match waits on three nodes and resolves
  // none. This is only the gate that the card is up; the measuring is below.
  await expect(page.getByText("Backup", { exact: true })).toBeVisible();
  await layoutSettled(page);

  // "100 fights" is one statement and reads as one
  // (the default field width pushed every unit onto its own line).
  const oneLine = await page.evaluate(() => {
    const card = [...document.querySelectorAll(".MuiPaper-root")].find((c) =>
      c.textContent?.includes("Backup"),
    )!;
    // The unit's OWN row, not the card's first field — Backup & sync opens
    // with the folder path, and measuring that against "battles" would compare
    // two unrelated rows.
    const unit = [...card.querySelectorAll("p")].find((p) => p.textContent?.trim() === "battles")!;
    const row = unit.closest('div[class*="MuiBox"], div')!;
    const input = row.querySelector(".MuiFormControl-root")!.getBoundingClientRect();
    const unitBox = unit.getBoundingClientRect();
    return unitBox.left >= input.right - 1 && unitBox.top < input.bottom;
  });
  expect(oneLine).toBe(true);
});

/**
 * Rows sit an EVEN distance apart, whatever control each one holds.
 *
 * The vertical gaps differed card to card. The cause
 * was that a card laid its rows out bare, so the distance between two of them
 * was whatever their CONTROLS happened to measure — a toggle group came out
 * 29px against a number field's 37, and MUI's Switch adds an 8px margin of its
 * own on top of that.
 *
 * Asserted as GEOMETRY across cards that deliberately hold different inputs:
 * number fields, a toggle group, and switches. A card that goes back to
 * spacing itself would show up here as an uneven card.
 */
test("rows are evenly spaced whatever control they hold", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await openSettings(page);

  const gapsOf = async (tab: Tab, title: string) => {
    await openTab(page, tab);
    const card = page.locator(".MuiPaper-root").filter({ hasText: title }).first();
    const rows = await card.evaluate((el) =>
      [...el.querySelectorAll("div")]
        .filter((d) => getComputedStyle(d).display === "grid" && d.children.length === 2)
        .map((r) => r.getBoundingClientRect())
        .map((b) => ({ top: Math.round(b.top), bottom: Math.round(b.bottom) })),
    );
    // Between a row and the next: a row of two lines is taller, never nearer.
    return rows.slice(1).map((row, i) => row.top - rows[i]!.bottom);
  };

  // Number fields only · switches · a select beside a number.
  // NOT "Enemies": its body is a TABLE, whose rows are laid out by the
  // table and not by the card's own `FieldRow` rhythm — the thing under test.
  const all = [
    ...(await gapsOf("Battle AI", "Champion stats")),
    ...(await gapsOf("Features", "Optimizer runs")),
    ...(await gapsOf("Lists & views", "Champion lists")),
  ];
  expect(all.length).toBeGreaterThan(5);
  expect(Math.max(...all) - Math.min(...all)).toBe(0);
});
