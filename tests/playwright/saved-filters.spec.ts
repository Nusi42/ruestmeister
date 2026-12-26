/**
 * Saved filters (`src/filters/presets.tsx`): a filter
 * kept under a name in the ACCOUNT's store (`filterPresets`), put back on with one click from a pinned
 * button or from the Filter button's RIGHT-CLICK menu, and taken off again by
 * clicking it once more.
 *
 * What the specs below pin down, because each of the three is a decision
 * rather than an implementation detail:
 *   · saving writes only the dimensions that were NARROWING, into the account;
 *   · applying MERGES and a second click LIFTS (the toggle);
 *   · a saved filter belongs to a CATALOG — a gear one never shows up on a
 *     champion list.
 */
import { expect, test } from "./fixtures";
import { byArg, DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

type Preset = { id: string; name: string; glyph: string; pinned: boolean; state: string };

/** The account's saved filters as the store hands them out. */
const savedFilters = (presets: unknown[]) =>
  byArg("family", { filterPresets: { presets }, arenaLog: null, routines: null, legLog: null });

/** The presets the page last wrote to the account's store. */
async function savedPresets(page: import("@playwright/test").Page): Promise<Preset[]> {
  const saves = (await readInvokeLog(page)).filter(
    (c) => c.command === "store_save_family" && c.args.family === "filterPresets",
  );
  expect(saves).toHaveLength(1);
  return (saves[0].args.value as { presets: Preset[] }).presets;
}

function artifactRow(id: number, kindId: number, rankId: number) {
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
    secondary: [],
  };
}

/** Two 6★ pieces and one 5★ — enough for a rank filter to bite. */
function dump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: {
      artifacts: [artifactRow(9301, 1, 6), artifactRow(9302, 2, 6), artifactRow(9303, 3, 5)],
    },
  };
}

/** Kael, wearing one piece a stored preset also names — enough for the
 *  Presets screen to list a member the champion filter can bite on. */
function presetsDump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1, 6)] },
    champions: {
      champions: [
        {
          id: 60,
          typeId: 1001,
          level: 60,
          grade: 6,
          marker: 0,
          locked: false,
          inStorage: false,
          inReserve: false,
          artifacts: { "1": 9001 },
          doubleAscend: { grade: 0, blessingId: 0 },
          masteries: [],
        },
      ],
    },
    teams: {
      order: ["p1"],
      teams: {
        p1: {
          name: "CB team",
          color: "#4e9af1",
          entries: { "60": { savedAt: 1, gear: { "1": 9001 } } },
        },
      },
    },
  };
}

/** The account holding one saved CHAMPION filter — 6★ champions — pinned. */
function configWithChampPreset() {
  return savedFilters([
    {
      id: "c1",
      name: "Six star",
      catalog: "champions",
      pinned: true,
      glyph: "",
      state: JSON.stringify({ stars: { __set: [6] } }),
      updated_ms: 1_700_000_000_000,
    },
  ]);
}

/** The account holding one saved gear filter — 6★ pieces — already pinned. */
function configWithPreset(pinned = true) {
  return savedFilters([
    {
      id: "p1",
      name: "Six star",
      catalog: "gear",
      pinned,
      glyph: "⚔️",
      state: JSON.stringify({ rank: { __set: [6] } }),
      updated_ms: 1_700_000_000_000,
    },
  ]);
}

test("a filter saves into the account and comes back from the Saved menu", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "6★", exact: true }).click();
  await expect(page.getByText("2 of 3 pieces", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Save as…" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Six star");
  await page.getByRole("button", { name: "Save", exact: true }).click();

  // It went to the ACCOUNT's store, not to session state: one preset whose
  // snapshot names only the rank dimension.
  const presets = await savedPresets(page);
  expect(presets).toHaveLength(1);
  expect(presets[0].name).toBe("Six star");
  // No icon chosen at save time — the letter stands in until one is picked.
  expect(presets[0].glyph).toBe("");
  expect(Object.keys(JSON.parse(presets[0].state))).toEqual(["rank"]);

  // Take the filter off by hand, then put the saved one back on from the menu.
  await page.getByRole("button", { name: "6★", exact: true }).click();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Six star" }).click();
  await expect(page.getByText("2 of 3 pieces", { exact: false })).toBeVisible();

  // Clicking it while it is on takes it back off — the same gesture, both ways.
  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Six star" }).click();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();
});

test("a pinned saved filter is a one-click toggle in the bar", async ({ page }) => {
  await mockTauri(page, {
    overrides: { store_get: dump(), store_load_family: configWithPreset() },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();

  const pin = page.getByRole("button", { name: "Saved filter Six star" });
  await expect(pin).toBeVisible();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();

  await pin.click();
  await expect(page.getByText("2 of 3 pieces", { exact: false })).toBeVisible();
  await pin.click();
  await expect(page.getByText("3 pieces", { exact: false })).toBeVisible();
});

test("the Presets screen champion list carries them too", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: presetsDump(),
      store_load_family: configWithChampPreset(),
      hero_search: [
        {
          id: 1001,
          name: "Kael",
          shortName: "Kael",
          affinity: "magic",
          faction: "DarkElves",
          rarity: "rare",
        },
      ],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();

  // Its members are a CHAMPION list, so the champion catalog's saved filters
  // are offered here exactly as they are on the roster screens — the extra
  // "Gear vs. preset" dimension this list mounts changes nothing about that.
  await expect(page.getByRole("button", { name: "Saved filter Six star" })).toBeVisible();
  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /Six star/ })).toBeVisible();
});

test("saved filters belong to their catalog", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: dump(),
      store_load_family: configWithPreset(),
      hero_search: [
        {
          id: 1001,
          name: "Kael",
          shortName: "Kael",
          affinity: "magic",
          faction: "DarkElves",
          rarity: "rare",
        },
      ],
    },
  });
  await page.goto("/");

  // The champion list speaks the champion catalog, so the gear preset is not
  // offered there — neither pinned in the bar nor inside the menu.
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved filter Six star" })).toHaveCount(0);
  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "No saved filters yet" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByRole("button", { name: "Saved filter Six star" })).toBeVisible();
});

test("a saved filter gets an icon, and the bar shows it", async ({ page }) => {
  // Starts with NO glyph, so the fallback letter is what the bar draws first.
  const withoutGlyph = savedFilters([
    {
      id: "p1",
      name: "Six star",
      catalog: "gear",
      pinned: true,
      glyph: "",
      state: JSON.stringify({ rank: { __set: [6] } }),
      updated_ms: 1_700_000_000_000,
    },
  ]);
  await mockTauri(page, { overrides: { store_get: dump(), store_load_family: withoutGlyph } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();

  const pin = page.getByRole("button", { name: "Saved filter Six star" });
  await expect(pin).toHaveText("S");

  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Manage/ }).click();
  await page.getByRole("button", { name: "Icon for Six star" }).click();
  await page.getByRole("button", { name: "Icon ⚔️" }).click();

  // It goes to the account with everything else the preset holds…
  const stored = await savedPresets(page);
  expect(stored[0].glyph).toBe("⚔️");
  expect(stored[0].pinned).toBe(true);

  // …and the bar draws it in place of the letter, without a reload.
  await page.getByRole("button", { name: "Close" }).click();
  await expect(pin).toHaveText("⚔️");
});

test("the save dialog opens already named, and the icon is picked right there", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "6★", exact: true }).click();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Save as…" }).click();

  // A suggested name, like a new team's — the verb is live before a keystroke.
  const field = page.getByLabel("Name", { exact: true });
  await expect(field).not.toHaveValue("");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();

  // The letter follows the draft until an icon is chosen…
  await field.fill("Six star");
  await page.getByRole("button", { name: "Icon for Six star" }).click();
  await page.getByRole("button", { name: "Icon 🏹" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  // …and the pick lands in the account with the filter.
  const presets = await savedPresets(page);
  expect(presets[0]).toMatchObject({ name: "Six star", glyph: "🏹" });
});

test("the pin is set while saving, and an overwrite starts from the old pin", async ({ page }) => {
  // Pinning a filter no longer takes a trip to Manage….
  await mockTauri(page, {
    overrides: { store_get: dump(), store_load_family: configWithPreset(true) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "6★", exact: true }).click();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Save as…" }).click();
  const pin = page.getByRole("checkbox", { name: "Pin to the filter bar" });
  const field = page.getByLabel("Name", { exact: true });
  // A new name starts unpinned; the name of a pinned filter starts pinned.
  await field.fill("Fresh one");
  await expect(pin).not.toBeChecked();
  await field.fill("Six star");
  await expect(pin).toBeChecked();
  // A new filter, pinned right here.
  await field.fill("Fresh one");
  await pin.check();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  const presets = await savedPresets(page);
  expect(presets.find((p) => p.name === "Fresh one")?.pinned).toBe(true);
});
