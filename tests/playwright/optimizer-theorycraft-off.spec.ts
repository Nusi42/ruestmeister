/**
 * The Optimizer's red Theorycraft button: it stands on the tab strip only
 * while a setting makes the run a theorycraft, its hover names those
 * settings, and a press turns them all off.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { acceptConfirm } from "./confirm";

test("the Theorycraft button names what it clears, and clears it", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.settings = {
    "60": {
      blessingId: 0,
      pool: { level16: true },
      glyphs: { "4:flat": { value: 5, exact: false } },
    },
  };
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  // By its TEXT: its tooltip names it, the way it names the panel Reset.
  const off = page.getByRole("button").filter({ hasText: /^Theorycraft$/ });
  await expect(off).toBeVisible();
  await off.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("Assume level 16");
  await expect(tip).toContainText("Glyph floors");
  await expect(tip).toContainText("Blessing");
  await expect(tip).not.toContainText("Assume max ascension");
  await expect(tip).not.toContainText("Masteries");
  // The blessing pick marks the Scenario tab; the button reads the same rule.
  const scenario = page.getByRole("tab", { name: /^Scenario/ });
  await expect(scenario).toHaveAccessibleName("Scenario Theorycraft");

  await off.click();
  await acceptConfirm(page, "Reset");
  await expect(off).toHaveCount(0);
  await expect(scenario).toHaveAccessibleName("Scenario");
});
