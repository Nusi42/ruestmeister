/**
 * Mastery-amount filter on the champ table: full (as many as the game
 * allows), partial, none — multi-select, any combination narrows to its union.
 */
import gameSurface from "../../src/gameSurface";
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const FULL = gameSurface.staticData.masteriesPerChampion;

function championRow(id: number, typeId: number) {
  return {
    id,
    typeId,
    level: 60,
    grade: 6,
    marker: 0,
    locked: false,
    inStorage: false,
    inReserve: false,
    artifacts: {},
  };
}

/** Sigmund has every mastery, Kael two, Athel none. Made-up ids past each
 *  one's capstone (the game's own Warmaster id); only the count matters to the filter. */
const CAP = 500161; // Warmaster, so the column draws a capstone beside the mark
function dump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    champions: {
      champions: [championRow(70, 1006), championRow(71, 1001), championRow(72, 1002)],
    },
    bonuses: {
      heroes: {
        "70": {
          masteryIds: [CAP, ...Array.from({ length: FULL - 1 }, (_, i) => 500100 + i)],
          masteries: {},
        },
        "71": { masteryIds: [500113, 500121], masteries: {} },
      },
    },
  };
}

const heroRow = (id: number, name: string) => ({
  id,
  name,
  shortName: name,
  affinity: "magic",
  faction: "DarkElves",
  rarity: "rare",
});

test("mastery amounts filter as a union and clear as one chip", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: dump(),
      hero_search: [heroRow(1006, "Sigmund"), heroRow(1001, "Kael"), heroRow(1002, "Athel")],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("3 champions")).toBeVisible();

  await page.getByRole("button", { name: "Filter" }).click();

  await page.getByRole("button", { name: "Partial", exact: true }).click();
  await expect(page.getByText("1 of 3 champions")).toBeVisible();

  await page.getByRole("button", { name: "Full", exact: true }).click();
  await expect(page.getByText("2 of 3 champions")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByText("Sigmund")).toBeVisible();
  await expect(page.getByText("Kael")).toBeVisible();
  await expect(page.getByText("Athel")).toHaveCount(0);

  await page.getByRole("button", { name: "full masteries · partial masteries" }).click();
  await expect(page.getByText("3 champions")).toBeVisible();
  await expect(page.getByText("Athel")).toBeVisible();
});

test("the Mastery column marks partial masteries only", async ({ page }, info) => {
  await mockTauri(page, {
    overrides: {
      store_get: dump(),
      hero_search: [heroRow(1006, "Sigmund"), heroRow(1001, "Kael"), heroRow(1002, "Athel")],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("3 champions")).toBeVisible();

  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(row("Sigmund").getByLabel("Partial masteries")).toHaveCount(0);
  await expect(row("Athel").getByLabel("Partial masteries")).toHaveCount(0);
  await expect(row("Kael").getByLabel("Partial masteries")).toBeVisible();

  await page.screenshot({ path: info.outputPath("mastery-column.png") });
  await row("Kael").getByLabel("Partial masteries").hover();
  await expect(page.getByText(`2 of ${FULL} learned`)).toBeVisible();
  await page.screenshot({ path: info.outputPath("mastery-column-hover.png") });
});
