/**
 * The Farm easter egg: a lucky roll every 10 minutes
 * names the Farm row "Fart" for 30 seconds, then "Farm" again. The clock is
 * the page's own, run forward; the roll always wins here.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

test("a lucky roll names the Farm row Fart for 30 s", async ({ page }) => {
  await mockTauri(page);
  await page.clock.install();
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.goto("/");

  const nav = page.getByRole("navigation");
  await expect(nav.getByText("Farm", { exact: true })).toBeVisible();

  await page.clock.runFor(10 * 60_000);
  await expect(nav.getByText("Fart", { exact: true })).toBeVisible();

  await page.clock.runFor(30_000);
  await expect(nav.getByText("Farm", { exact: true })).toBeVisible();
});
