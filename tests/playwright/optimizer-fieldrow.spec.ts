/**
 * A GATED row is still a row. `Gated` wraps its content in a TodoFrame, which
 * is inline-flex so a single disabled control (a Button, a Select) keeps its
 * natural size — but wrapping a whole FieldRow that way shrank the row to its
 * content, so the label's one-third was measured against the shrunken box
 * instead of the card: "DEF destroyed" ellipsed to "DEF destr…" while the
 * ungated row directly above it sat at full width, and "Survival" squeezed its
 * caption onto two lines.
 *
 * So: every FieldRow in a card shares one label width, gated or not.
 */
import { expect, test } from "./fixtures";
import { layoutSettled } from "./settle";
import { mockTauri } from "./tauri-mock";

/** Per card, the distinct label-column widths across all of its FieldRows. */
async function labelWidthsPerCard(page: import("@playwright/test").Page) {
  await layoutSettled(page);
  return page.evaluate(() => {
    const cards: Record<string, { widths: number[]; ellipsed: string[]; stacked: string[] }> = {};
    for (const card of document.querySelectorAll(".MuiPaper-root")) {
      const title = card.querySelector(".MuiTypography-overline")?.textContent?.trim() ?? "?";
      for (const el of card.querySelectorAll("*")) {
        if (getComputedStyle(el).display !== "grid" || el.children.length !== 2) continue;
        const label = el.children[0] as HTMLElement;
        const lr = label.getBoundingClientRect();
        const cr = el.children[1].getBoundingClientRect();
        const text = (label.textContent ?? "").trim();
        const entry = (cards[title] ??= { widths: [], ellipsed: [], stacked: [] });
        entry.widths.push(Math.round(lr.width));
        // A label that ellipses has lost its name to the layout.
        if (label.scrollWidth > label.clientWidth + 1) entry.ellipsed.push(text);
        // Beside its control, never under it.
        if (cr.top >= lr.bottom - 1) entry.stacked.push(text);
      }
    }
    return cards;
  });
}

for (const [tab, width] of [
  ["Scenario", 1400],
  ["Scenario", 1100],
  ["Slots & Glyphs", 1400],
  ["Slots & Glyphs", 1100],
] as const) {
  test(`gated rows line up with ungated ones — ${tab} at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });
    await mockTauri(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Optimizer", exact: true }).click();
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const bad: string[] = [];
    for (const [card, { widths, ellipsed, stacked }] of Object.entries(
      await labelWidthsPerCard(page),
    )) {
      if (!widths.length) continue;
      // The gated frame costs the glyph and its gap; anything past that means
      // the row was re-based on a shrunken box rather than the card.
      const spread = Math.max(...widths) - Math.min(...widths);
      if (spread > 8) bad.push(`${card}: label widths spread ${spread}px (${widths.join("/")})`);
      if (ellipsed.length) bad.push(`${card}: ellipsed ${ellipsed.join(", ")}`);
      if (stacked.length) bad.push(`${card}: control under label — ${stacked.join(", ")}`);
    }
    expect(bad).toEqual([]);
  });
}
