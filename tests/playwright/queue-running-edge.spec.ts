/**
 * The RUNNING entry wears a travelling EDGE, not a tinted fill.
 *
 * A filled row is how this app spells SELECTED everywhere else, so the
 * running entry read as "the one you picked" — and in the optimizer that is a
 * live question, since the subject on screen and the entry being searched are
 * routinely not the same one.
 *
 * The mechanism is fussier than it looks and fails SILENTLY when it breaks:
 * the arc is a conic gradient rotated through a registered custom property
 * and clipped to a ring by an xor mask. Drop the `@property` and the angle
 * stops interpolating (the gradient jumps rather than sweeps); drop a mask
 * layer and the gradient floods the whole chip instead of its border. Neither
 * throws. So this pins the parts rather than a screenshot.
 *
 * `queueSession.current` is runtime state the store dump cannot reach, so the
 * live row is not reachable from the mock — what is pinned here is that the
 * ingredients the rule needs are present and correctly typed.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

test("the edge angle is a registered angle, so the arc sweeps rather than jumps", async ({
  page,
}) => {
  await mockTauri(page, {});
  await page.goto("/");

  // The registration itself, in the stylesheet. Checked as a RULE rather than
  // by probing computed style: an invalid value on a registered property is
  // rejected at parse time, so `setProperty` tricks report the same thing for
  // a registered and an unregistered property and prove nothing.
  const rule = await page.evaluate(() => {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const r of Array.from(sheet.cssRules)) {
          const t = r.cssText || "";
          if (t.includes("@property") && t.includes("--ruestmeister-edge-angle")) return t;
        }
      } catch {
        // A cross-origin sheet cannot be read; none of ours are.
      }
    }
    return null;
  });
  expect(rule).not.toBeNull();
  // <angle>, not a bare string — this is the whole difference between a sweep
  // and a one-frame jump from 0deg to 360deg.
  expect(rule).toMatch(/syntax:\s*"<angle>"/);
  expect(rule).toMatch(/initial-value:\s*0deg/);
});

test("the arc colours are skin vars, and the tail is the head faded", async ({ page }) => {
  await mockTauri(page, {});
  await page.goto("/");

  const { head, tail } = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      head: s.getPropertyValue("--ruestmeister-edge-head").trim(),
      tail: s.getPropertyValue("--ruestmeister-edge-tail").trim(),
    };
  });
  // The app's own blue — the channel that already means "happening now".
  expect(head).toBe("#46c8f0");
  // The tail is the same hue carrying an alpha, never a second colour.
  expect(tail).toMatch(/^rgba\(70,\s*200,\s*240,\s*0\.15\)$/);
});
