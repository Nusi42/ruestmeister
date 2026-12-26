/**
 * The Slots & Glyphs tab lays out like every other settings tab: ordinary
 * masonry cards, all one width.
 *
 * Its cards used to be capped "sheets" that spanned every column — a rule
 * from when both were wide tables of short rows. That left the tab showing
 * three cards at three different widths (872 / 872 / 515) and stacked down a
 * single column, while Scenario two tabs over fits three cards side by side.
 * The slot board caps its own tiles and the glyph rows have a fixed label
 * column, so neither card needs the width a span was buying.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri } from "./tauri-mock";

/** Two 430px columns + the 12px section gap between them. */
const TWO_COLUMNS = 430 * 2 + 12;

/** The Paper the card's title sits in. */
const cardOf = (page: Page, title: string) =>
  page
    .getByText(title, { exact: true })
    .first()
    .locator('xpath=ancestor::div[contains(@class,"MuiPaper-root")][1]');

async function openTab(page: Page, tab: RegExp) {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: tab }).click();
}

/**
 * Every card on the tab is a masonry COLUMN, all the same width.
 * They used to be capped "sheets" that spanned the columns, so
 * the tab showed three cards at three different widths — while Scenario, two
 * tabs over, fits three ordinary cards side by side. This is the guard for
 * that: one width, and real columns.
 */
const TAB_CARDS = ["Slots & Ascension", "Gear pool", "Glyph floors", "Upgrades"];

test("the tab's cards are one width, in columns", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1250 });
  await openTab(page, /Slots/);

  const boxes = [];
  for (const title of TAB_CARDS) {
    const card = cardOf(page, title);
    await expect(card).toBeVisible();
    boxes.push((await card.boundingBox())!);
  }

  // ONE width. It used to be 872 / 872 / 515.
  const widths = boxes.map((b) => Math.round(b.width));
  expect(new Set(widths).size).toBe(1);

  // …and genuinely in columns: something sits beside the first card, rather
  // than every card stacking down a single column as a span forces.
  expect(boxes.some((b) => Math.round(b.x) > Math.round(boxes[0].x))).toBe(true);
});

test("a narrow window stacks them without scrolling the page", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1000 });
  await openTab(page, /Slots/);

  const box = (await cardOf(page, "Slots & Ascension").boundingBox())!;
  expect(box.width).toBeLessThan(TWO_COLUMNS);
  // Wide content owns its own overflow — the page never scrolls sideways.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    ),
  ).toBe(false);
});
