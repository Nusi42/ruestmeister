/**
 * Chaos-ore rework (`rerollsCount`): the game's own counter for a piece whose
 * substats it redid. It reaches the UI in the raw artifact row, so a piece
 * carries the mark with no plugin change — the badge rides the gear icon's
 * top-right corner and the "Reworked" row filters on it.
 *
 * The hover is asserted as a LABEL, never a native `title` (house rule).
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** `rerollsCount` omitted entirely = a piece the game never reworked, which is
 *  how every row looked before the counter was read. The game never sends
 *  more than 1 — a piece can only be reworked once — but the row is typed as
 *  the counter it is, so the reader stays honest about what arrives. */
function artifactRow(id: number, kindId: number, rerollsCount?: number) {
  return {
    id,
    kindId,
    rankId: 6,
    rarityId: 4,
    setKindId: 1,
    level: 16,
    ascendLevel: 0,
    readOnly: false,
    primary: { id: 1, isAbsolute: 1, statValue: 1000, glyphValue: 0, mValue: 0 },
    secondary: [],
    ...(rerollsCount === undefined ? {} : { rerollsCount }),
  };
}

/** Three pieces: one the game never touched (no field at all), one it sent an
 *  explicit 0 for — the same thing — and one it reworked. */
function dump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: {
      artifacts: [artifactRow(9401, 1), artifactRow(9402, 2, 0), artifactRow(9403, 3, 1)],
    },
  };
}

test("only the reworked piece wears the badge, and it says so on hover", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();

  // Exactly one of the three carries it — a missing field and an explicit 0
  // both mean untouched, and neither draws anything.
  await expect(page.getByLabel("Reworked")).toHaveCount(1);

  // Presence alone: the badge is the glyph, with no count anywhere. The game
  // reworks a piece at most once, so there is no number to show.
  const badge = page.getByLabel("Reworked").first();
  await expect(badge).toHaveText("⟳");
  // Ours, not the browser's: the badge explains itself through a tooltip.
  await expect(badge).not.toHaveAttribute("title", /./);
  await badge.hover();
  await expect(page.getByRole("tooltip").getByText("Reworked")).toBeVisible();
});

test("the Reworked row splits the collection both ways", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();

  // It lives under "Glyphs & bonuses", beside Glyphs and Anomalous. Anchored
  // on its own row: "Reworked" is also the badge's hover text.
  const row = page.locator("div", { has: page.getByText("Reworked", { exact: true }) }).last();

  await row.getByRole("button", { name: "Reworked", exact: true }).click();
  await expect(page.getByText("1 of 3 pieces", { exact: false })).toBeVisible();

  // Untouched is the complement — and both on means "either", which SFC's
  // three-state cycle cannot say.
  await row.getByRole("button", { name: "Untouched", exact: true }).click();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();

  await row.getByRole("button", { name: "Reworked", exact: true }).click();
  await expect(page.getByText("2 of 3 pieces", { exact: false })).toBeVisible();
});
