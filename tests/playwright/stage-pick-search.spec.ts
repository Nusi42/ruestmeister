/**
 * The place picker's search finds a place by its own
 * name, or by a champion any of its stages fields — "where do I meet her?".
 * An area with no match is left out of the rail; one with a match opens.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { areaHeader, openEnemyPicker, regionButton } from "./stage-picker";

/** Kaerok Castle Normal's opener — named here, because the default mock
 *  names nobody and a champion search needs a name to find. */
const KAEROK_OPENER = {
  id: 21010,
  name: "Searchable Sentry",
  shortName: "Searchable Sentry",
  affinity: "force",
  faction: "Unknown",
  rarity: "legendary",
};

test("the search finds a place by its name and by a champion in it", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { hero_search: [KAEROK_OPENER] } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  const search = dialog.getByPlaceholder("Search places and champions");

  // By the place's own name: its area opens on its own, and an area with no
  // match (Dungeons) leaves the rail.
  await search.fill("kaerok");
  await expect(regionButton(dialog, "Kaerok Castle")).toBeVisible();
  await expect(regionButton(dialog, "Sewers of Arnoc")).toHaveCount(0);
  await expect(areaHeader(dialog, "Dungeons")).toHaveCount(0);

  // By a champion: the place that fields her is found though its name says
  // nothing of her.
  await search.fill("searchable sent");
  await expect(regionButton(dialog, "Kaerok Castle")).toBeVisible();

  // …and picking that place opens where she stands, not on its default
  // fight (the strongest tier's last stage, which does not field her).
  await regionButton(dialog, "Kaerok Castle").click();
  await expect(
    dialog.getByRole("button").filter({ hasText: "Searchable Sentry" }).first(),
  ).toBeVisible();

  // While searching, an area's header takes its first match.
  await search.fill("kaerok");
  await areaHeader(dialog, "Campaign").click();
  await expect(regionButton(dialog, "Kaerok Castle")).toHaveAttribute("aria-current", "true");

  // Escape empties the box, and the whole rail is back.
  await search.press("Escape");
  await expect(areaHeader(dialog, "Dungeons")).toBeVisible();
});
