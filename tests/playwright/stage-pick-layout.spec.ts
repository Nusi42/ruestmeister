/**
 * The stage picker's champion table fits its pane, and its rows hold their
 * own content.
 *
 * From two user reports: a horizontal scrollbar sat under the pane for ~10px
 * of nothing — the stage slider's thumb, which is CENTRED on its value and so
 * hangs half outside the track at either end; and the theme
 * pinned every toggle at one control height, so a champion — a toggle —
 * shrank to its border and spilled into the next one.
 *
 * Geometry, so it is asserted against the real layout rather than the tokens
 * that feed it.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion } from "./stage-picker";

test("the champion table never scrolls sideways at a full window", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  // Champion Proving Grounds fields six champions and carries the stage
  // slider (27 stages), which is what put the scrollbar there.
  await pickRegion(dialog, "Dungeons", "Champion Proving Grounds");

  // `scrollWidth` is the honest measure: it counts the slider thumb's
  // overhang and the table's fixed tracks alike.
  const overflow = await dialog.getByRole("tablist", { name: "Round" }).evaluate((tabs) => {
    let node: HTMLElement | null = tabs as HTMLElement;
    while (node && getComputedStyle(node).overflowX !== "auto") node = node.parentElement;
    return node ? node.scrollWidth - node.clientWidth : -1;
  });
  expect(overflow).toBe(0);
});

test("a champion row holds its content, and no two rows overlap", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Dungeons", "Champion Proving Grounds");
  // Stage 15 fields six champions (the stage in the report).
  const slider = dialog.getByRole("slider");
  await slider.focus();
  await page.keyboard.press("Home");
  for (let i = 1; i < 15; i++) await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("15");
  const rows = dialog.locator(".MuiToggleButton-root").filter({ has: page.locator("[data-stat]") });
  await expect.poll(() => rows.count()).toBeGreaterThan(5);

  const boxes = await rows.evaluateAll((all) =>
    all.map((b) => {
      const r = b.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, spill: b.scrollHeight - b.clientHeight };
    }),
  );
  for (const b of boxes) expect(b.spill).toBeLessThanOrEqual(1);
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i]!.top, `rows ${i - 1} and ${i} overlap`).toBeGreaterThanOrEqual(
      boxes[i - 1]!.bottom - 1,
    );
  }
});
