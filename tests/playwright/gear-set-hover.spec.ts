/**
 * A set's header on the Gear screen explains the set on hover: its bonus
 * text as the game writes it, the buff and stat words in their colours —
 * the same text the Sets tab's tiles show.
 */
import { expect, test } from "./fixtures";
import { openPage } from "./nav";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** Mercurial — a variable set whose tiers name Total Guard. */
const MERCURIAL = 66;

function artifactRow(id: number, kindId: number, setKindId: number) {
  return {
    id,
    kindId,
    setKindId,
    rankId: 5,
    rarityId: 4,
    level: 16,
    ascendLevel: 0,
    requiredFraction: 0,
    readOnly: false,
    primary: { id: 1, isAbsolute: 1, statValue: 1000, glyphValue: 0, mValue: 0 },
    secondary: [],
  };
}

test("a set header's hover shows the set's bonus, coloured", async ({ page }) => {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...base,
        artifacts: { artifacts: [artifactRow(9501, 1, MERCURIAL), artifactRow(9502, 2, 1)] },
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Gear");

  const bar = page.getByRole("button", { name: "Mercurial", exact: false }).first();
  const name = bar.getByText("Mercurial", { exact: true });
  await name.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("Set Bonus (9 pcs.): Grants the wearer 3 Total Guard stacks");
  // The plate is anchored on the icon and name, not on the full-width bar: a
  // bar anchor put it at the far end of a wide row, away from the name.
  await expect(bar).not.toHaveAttribute("aria-describedby");
  await expect(name.locator("xpath=..")).toHaveAttribute("aria-describedby", /.+/);
  // The game's text carries no colour of its own: the buff name and the stat
  // bonus are coloured by the vocabulary, and differ from the plain text.
  const guard = tip.getByText("Total Guard", { exact: true }).first();
  const hp = tip.getByText("HP +15%", { exact: true });
  const plain = await tip.evaluate((el) => getComputedStyle(el).color);
  await expect(guard).not.toHaveCSS("color", plain);
  await expect(hp).not.toHaveCSS("color", plain);
  await expect(guard).not.toHaveCSS("color", await hp.evaluate((el) => getComputedStyle(el).color));
  if (process.env.SETS_SHOT) await page.screenshot({ path: process.env.SETS_SHOT });
});
