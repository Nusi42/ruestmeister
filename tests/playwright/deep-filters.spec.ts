/**
 * The filter registry (`src/filters`): every collection
 * mounts the same catalog, so a dimension defined once works on the Gear
 * screen and the champ table alike — the option panel is sectioned, a section
 * that narrows wears its own clear ✕, and the identity cluster (blessing,
 * bottom-row mastery) filters and shows on the roster.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

function artifactRow(id: number, kindId: number, rankId: number, secondary: unknown[] = []) {
  return {
    id,
    kindId,
    rankId,
    rarityId: 4,
    setKindId: 1,
    level: 16,
    ascendLevel: 0,
    readOnly: false,
    primary: { id: 1, isAbsolute: 1, statValue: 1000, glyphValue: 0, mValue: 0 },
    secondary,
  };
}

/** A SPD substat line with `rolls` upgrades. */
const spdLine = (rolls: number) => ({
  id: 4,
  isAbsolute: 1,
  statValue: 5 + rolls * 4,
  glyphValue: 0,
  mValue: 0,
  level: rolls,
});

function championRow(
  id: number,
  typeId: number,
  extra: { blessingId?: number; masteries?: number[] } = {},
) {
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
    doubleAscend: { grade: extra.blessingId ? 2 : 0, blessingId: extra.blessingId ?? 0 },
    masteries: extra.masteries ?? [],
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

/** Two 6★ pieces (one with a SPD substat) and one 5★ piece; Kael wears the
 *  Ward of the Fallen blessing (1101) and has Helmsmasher (500162), Athel
 *  neither. */
function dump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: {
      artifacts: [
        artifactRow(9301, 1, 6, [spdLine(3)]),
        artifactRow(9302, 2, 6),
        artifactRow(9303, 3, 5),
      ],
    },
    champions: {
      champions: [
        championRow(80, 1001, { blessingId: 1101, masteries: [500162] }),
        championRow(81, 1022),
      ],
    },
  };
}

test("gear narrows by rank and substat from the sectioned panel", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  // Rank lives in the "Piece" section; picking 6★ narrows to two.
  await page.getByRole("button", { name: "6★", exact: true }).click();
  await expect(page.getByText("2 of 3 pieces", { exact: false })).toBeVisible();
  // The section that narrows wears its own clear affordance.
  await expect(page.getByRole("button", { name: "Clear Piece" })).toBeVisible();

  // Substats: SPD as a must-have narrows to the one piece that rolled it.
  // Anchored on the "Substats" ROW, never on a position among the panel's SPD
  // buttons — main stat and ascension stat offer one each, so an index here
  // silently retargets whenever the Stats section gains a row.
  await page
    .locator("div", { has: page.getByText("Substats", { exact: true }) })
    .last()
    .getByRole("button", { name: "SPD", exact: true })
    .click();
  await expect(page.getByText("1 of 3 pieces", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");

  // Each dimension is ONE chip; clearing the rank chip keeps the substat one.
  await page.getByRole("button", { name: "6★", exact: true }).click();
  await expect(page.getByText("1 of 3 pieces", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "subs SPD" }).click();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();
});

test("every Stats row states its live counts, ascension stats included", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();

  // The ascension bonus is its own row in Stats — the vocabulary comes from
  // the reference table, so it offers stats no main stat does (RES).
  const ascendRow = page
    .locator("div", { has: page.getByText("Ascension stat", { exact: true }) })
    .last();
  await expect(ascendRow.getByRole("button", { name: "RES", exact: true })).toBeVisible();

  // A substat button carries its match count on the hover plate: one of the
  // three pieces rolled SPD.
  const subsRow = page.locator("div", { has: page.getByText("Substats", { exact: true }) }).last();
  await subsRow.getByRole("button", { name: "SPD", exact: true }).hover();
  await expect(page.getByText("1 piece", { exact: false })).toBeVisible();
});

test("the champ table filters by blessing and shows the identity cluster", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: dump(),
      hero_search: [heroRow(1001, "Kael"), heroRow(1022, "Athel")],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("2 champions")).toBeVisible();

  // The identity column: Helmsmasher's icon has no art in tests, so its
  // fallback letter is what renders — one per champion who has it.
  await expect(page.getByRole("columnheader", { name: "Blessing", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Mastery", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  // The blessing tile shows the blessing's real art now that it ships as a
  // bundled asset — it used to wear initials, so the tile was
  // addressed as "WF". The art carries the blessing's NAME as its alt text,
  // which is the better handle either way.
  await page.getByRole("button", { name: "Ward of the Fallen" }).first().click();
  await expect(page.getByText("1 of 2 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Ward of the Fallen" })).toBeVisible();
  await expect(page.getByText("Kael")).toBeVisible();
  await expect(page.getByText("Athel")).toHaveCount(0);
});
