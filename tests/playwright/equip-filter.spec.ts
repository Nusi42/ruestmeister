/**
 * Equipment-state filter on the champ table: fully /
 * partially / not equipped, multi-select — any combination narrows to its
 * union. "Fully" respects the game's own slot gates (Ring 4★, Amulet asc 5,
 * Banner asc 6): a slot a champion cannot use yet does not count against her.
 */
import { expect, test } from "./fixtures";
import { artifactRow, championRow, DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** Sigmund (typeId …6 = ascension 6, all 9 slots usable) wears all nine;
 *  Kael wears one of his seven usable slots; Athel wears nothing. */
function dump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  const nine = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [String(i + 1), 9100 + i + 1]),
  );
  return {
    ...base,
    artifacts: {
      artifacts: [
        ...Array.from({ length: 9 }, (_, i) => artifactRow(9100 + i + 1, i + 1)),
        artifactRow(9201, 1),
      ],
    },
    champions: {
      champions: [
        championRow(70, 1006, nine),
        championRow(71, 1001, { "1": 9201 }),
        championRow(72, 1002, {}),
      ],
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

test("equipment states filter as a union and clear as one chip", async ({ page }) => {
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

  // One state: only the bare champion remains.
  await page.getByRole("button", { name: "No gear" }).click();
  await expect(page.getByText("1 of 3 champions")).toBeVisible();

  // Not exclusive: adding "fully equipped" widens to the union of the two.
  await page.getByRole("button", { name: "Fully equipped" }).click();
  await expect(page.getByText("2 of 3 champions")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByText("Sigmund")).toBeVisible();
  await expect(page.getByText("Athel")).toBeVisible();
  // Kael wears one of seven usable slots — partial, filtered out.
  await expect(page.getByText("Kael")).toHaveCount(0);

  // The active states read as ONE chip; clearing it restores everyone.
  await page.getByRole("button", { name: "fully equipped · no gear" }).click();
  await expect(page.getByText("3 champions")).toBeVisible();
  await expect(page.getByText("Kael")).toBeVisible();
});
