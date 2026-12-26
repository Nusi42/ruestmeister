/**
 * Game names follow the GAME client's language (docs/ssot.md, "Game names"):
 * once the backend has read them, the places, stats and the game words of
 * the catalog show the game's own text, and the English built-in is the
 * fallback. The language here is made up for the test: Esperanto, with
 * invented texts — no real client string, no account data.
 */
import { expect, test } from "./fixtures";
import { afterCommand, emitTauriEvent, mockTauri } from "./tauri-mock";
import { GAME_NAMES_EVENT } from "../../src/appEvents";
import stages from "../../docs/reference/data/stages.json" with { type: "json" };
import gameSurface from "../../shared/game-surface.json" with { type: "json" };
import resources from "../../docs/reference/data/resource-icons.json" with { type: "json" };

// An area the SSOT gives a label key of its own reads that key, not the corpus one.
const areaKey = (key: string) =>
  (gameSurface.gameNames.labels as Record<string, string>)[`areas.areaLabels.${key}`] ??
  stages.areas.find((a) => a.key === key)!.nameKey;
const regionKey = (key: string) => stages.regions.find((r) => r.key === key)!.nameKey;

const NONE = { lang: null, languages: [], readAtMs: null, reading: null, error: null };
const ENGLISH = { status: NONE, texts: {}, skills: {}, masteryTexts: {} };
const ESPERANTO = {
  status: { ...NONE, lang: "eo", languages: ["eo"], readAtMs: Date.UTC(2026, 0, 2) },
  texts: {
    [areaKey("Story")]: "Kampanjo",
    [regionKey("Region1")]: "Kastelo Kaerok",
  },
  skills: {},
  masteryTexts: {},
};

test("the names follow the game once it is read, English until then", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: { game_names: afterCommand("game_names_read", ENGLISH, ESPERANTO) },
  });
  await page.goto("/");

  // Nothing read: the built-in English.
  await page.getByRole("button", { name: "Places", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Campaign/ }).first()).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  const status = page.getByTestId("game-names-status");
  await expect(status).toHaveText("English names until the app reads the game");

  // A read in progress shows how far it is.
  await emitTauriEvent(page, GAME_NAMES_EVENT, { ...NONE, reading: { done: 2, total: 5 } });
  await expect(status).toHaveText("Reading names: 2 of 5");

  // The press reads them; the game's language takes over.
  await emitTauriEvent(page, GAME_NAMES_EVENT, NONE);
  await page.getByRole("button", { name: "Read names again" }).click();
  await expect(status).toContainText("Names in Esperanto");

  await page.getByRole("button", { name: "Places", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Kampanjo/ }).first()).toBeVisible();
  await page.getByPlaceholder("Search places and champions").fill("kastelo");
  await expect(page.getByRole("button", { name: /Kastelo Kaerok/ }).first()).toBeVisible();
});

// A resource is named by its own key (the resource corpus's `nameKey`); the
// World Boss and the Grim Forest zones have no name in the client, so they
// are the app's words and follow the APP's language, not the game's.
const ESPERANTO_PLACES = {
  ...ESPERANTO,
  texts: {
    ...ESPERANTO.texts,
    [resources.resources.Energy.nameKey]: "Energio",
    // The client's own text for these regions: the raw id, or the area's
    // name four times — never what the app shows.
    [regionKey("CooperationEventWorldBoss")]: "CoopEventWorldBoss",
    [regionKey("FoggyForestEasyZone")]: "Arbaro",
  },
};

test("a resource takes the game's name; a place the game cannot name takes the app's", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.addInitScript(() => localStorage.setItem("ruestmeister.lang", "de-DE"));
  await mockTauri(page, { overrides: { game_names: ESPERANTO_PLACES } });
  await page.goto("/");

  // Home's energy tile names it on its hover, in the game's language.
  await page.getByText("120,0").first().hover();
  await expect(page.getByRole("tooltip")).toContainText("Energio");

  // The places the client cannot name read the German catalog, whatever the
  // game's language — the client's own text for them never shows.
  await page.getByRole("button", { name: "Orte", exact: true }).click();
  await page
    .getByRole("button", { name: /^Grim Forest/ })
    .first()
    .click();
  for (const zone of ["Leichte Zone", "Mittlere Zone", "Schwere Zone", "Alptraum-Zone"])
    await expect(page.getByText(zone, { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: /^Weltboss/ })
    .first()
    .click();
  // The area and its one region both.
  await expect(page.getByRole("button", { name: "Weltboss", exact: true })).toHaveCount(2);
  await expect(page.getByText(/CoopEventWorldBoss|Arbaro/)).toHaveCount(0);
});
