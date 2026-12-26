/**
 * ONE control height ("we have too many different
 * styles and sizes"). Every Button, ToggleButton, IconButton and single-line
 * field on every page is `CONTROLS.buttonHeight` tall — the theme pins it,
 * so what a call site puts inside (an icon, a Typography variant, a named
 * variant) can no longer decide the height.
 *
 * Three named exceptions, and only these:
 * - the SUBJECT pickers (`champPickerHeight`) — they carry faces over a name
 *   and a detail line, the one control with two lines;
 * - IN-ROW actions (`actionGlyph` in an IconButton) — the remove/add marks
 *   inside a dense row or a condition pill, which a 30px box would burst;
 * - the header's Optimizer slot (`data-status-badge`), a status reading that
 *   takes a press and so wears the badge height of the readings beside it.
 *
 * Measured, not eyeballed: the drift this guards against was 2px (a toggle
 * beside a button), which reads as "something is off" without being
 * obviously wrong in a screenshot.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";

const PAGES = ["Home", "Battle", "Champions", "Gear", "Teams", "Optimizer", "Settings"];
const CONTROL = 30;
const SUBJECT = 44;
const INLINE = 24;

test("every control on every page is one of the named heights", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.testLong);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page);
  await page.goto("/");
  const off: string[] = [];
  for (const name of PAGES) {
    await page.getByRole("button", { name, exact: true }).first().click();
    await page.waitForTimeout(800);
    const found = await page.evaluate(() => {
      const out: { kind: string; h: number; text: string; badge: boolean }[] = [];
      const sel =
        ".MuiButton-root, .MuiToggleButton-root, .MuiIconButton-root, .MuiOutlinedInput-root:not(.MuiInputBase-multiline)";
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const kind = el.className.match(
          /Mui(Button|ToggleButton|IconButton|OutlinedInput)-root/,
        )![1]!;
        const text = (el.getAttribute("aria-label") || el.innerText || "").trim().slice(0, 40);
        out.push({
          kind,
          h: Math.round(r.height),
          text,
          badge: el.hasAttribute("data-status-badge"),
        });
      }
      return out;
    });
    for (const c of found) {
      const ok =
        c.h === CONTROL ||
        (c.h === SUBJECT && c.kind !== "OutlinedInput") ||
        (c.h === INLINE && (c.kind === "IconButton" || c.badge));
      if (!ok) off.push(`${name}: ${c.kind} "${c.text}" is ${c.h}px`);
    }
  }
  expect(off).toEqual([]);
});
