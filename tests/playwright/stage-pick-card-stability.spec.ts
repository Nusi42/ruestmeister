/**
 * The stage picker's champion table HOLDS STILL as the stage changes:
 * every column keeps its x, every row its height, and the
 * footer's button stays where it was.
 *
 * The cards it replaced each sized themselves to their champion — a name that
 * wrapped pushed the stats under it down, and a boss
 * with a long kit grew a card the others did not. The table has fixed tracks
 * instead, so this pins them by GEOMETRY, read off the real layout: a token
 * can change without anyone noticing a column started to follow its content.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion } from "./stage-picker";

/** A corpus row shaped like the backend's. Names of DIFFERENT lengths are the
 *  point: one short against three long is what moved the old cards. */
const named = (id: number, name: string) => ({
  id,
  name,
  shortName: name,
  affinity: "magic",
  faction: "Unknown",
  rarity: "legendary",
});

test("the table's columns, rows and footer hold still as the stage changes", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await mockTauri(page, {
    overrides: {
      hero_search: [
        named(23616, "Arcane Guardian"),
        named(23646, "Bommal"),
        named(23620, "Ramantu Drakesblood"),
        named(23630, "Sandlashed Survivor"),
      ],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Dungeons", "Champion Proving Grounds");
  const slider = dialog.getByRole("slider").first();
  // Champion rows: the whole stage casts nothing and is one line by design.
  const rows = dialog
    .locator(".MuiToggleButton-root")
    .filter({ has: page.locator("[data-stat]") })
    .filter({ hasNotText: "Highest on this stage" });

  /** Every row's top-to-bottom height, the x of each stat column (read off
   *  every row, so a column that differs between two rows fails too), and the
   *  footer button's box. */
  const measure = async () => {
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    const heights: number[] = [];
    const columns: string[] = [];
    for (let i = 0; i < count; i++) {
      const row = rows.nth(i);
      heights.push(Math.round((await row.boundingBox())?.height ?? 0));
      const xs = await row
        .locator("[data-stat]")
        .evaluateAll((cells) => cells.map((c) => Math.round(c.getBoundingClientRect().left)));
      columns.push(xs.join(","));
    }
    const footer = await dialog.getByRole("button", { name: /^Use / }).last().boundingBox();
    return { count, heights, columns, footer };
  };

  // Stage 8 fields four champions; stage 15 fields six.
  await slider.fill("8");
  const a = await measure();
  await slider.fill("15");
  await expect.poll(async () => (await measure()).count).toBeGreaterThan(a.count);
  const b = await measure();

  // One height for every row, on both stages.
  expect(new Set([...a.heights, ...b.heights]).size).toBe(1);
  // One set of column positions for every row, on both stages.
  expect(new Set([...a.columns, ...b.columns]).size).toBe(1);
  // The footer did not move.
  expect(b.footer).toEqual(a.footer);
});
