/**
 * Three roster tools:
 *
 *   - **Last used**: when a champion or a piece was last in a recorded
 *     battle — the champions' column and filter, the gear card's mark and
 *     its hover (who wore it, where, when);
 *   - the **Effects** filters: what a champion's skills do, matched against
 *     every pick;
 *   - **Selected only**: the view toggle beside Select all — an unticked row
 *     stays for the grace time, and the toggle turns itself off once nothing
 *     is selected.
 *
 * All ids are made up.
 */
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, defaultConfigForTest, mockTauri } from "./tauri-mock";

const KAEL = 1001;
const ATHEL = 1002;
const ELHAIN = 1003;

const championRow = (id: number, typeId: number, artifacts: Record<string, number> = {}) => ({
  id,
  typeId,
  level: 60,
  grade: 6,
  marker: 0,
  locked: false,
  inStorage: false,
  inReserve: false,
  artifacts,
  doubleAscend: { grade: 0, blessingId: 0 },
  masteries: [],
});

const heroRow = (id: number, name: string) => ({
  id,
  name,
  shortName: name,
  affinity: "magic",
  faction: "DarkElves",
  rarity: "rare",
});

function artifactRow(id: number) {
  return {
    id,
    kindId: 1,
    rankId: 5,
    rarityId: 4,
    setKindId: 1,
    level: 16,
    ascendLevel: 0,
    readOnly: false,
    primary: { id: 1, isAbsolute: 1, statValue: 1000, glyphValue: 0, mValue: 0 },
    secondary: [],
  };
}

/** Kael fought 3 days ago wearing piece 9101; Athel 200 days ago; Elhain
 *  never. Piece 9102 was never in a recorded battle. Half a day past the
 *  third: on the exact edge, a page clock a moment behind the test's read 2d. */
function dump(now: number) {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  const kaelFight = { lastMs: now - 3.5 * DAY_MS, fights: 4, stageId: 0, heroId: 80, typeId: KAEL };
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9101), artifactRow(9102)] },
    champions: {
      champions: [
        championRow(80, KAEL, { "1": 9101 }),
        championRow(81, ATHEL),
        championRow(82, ELHAIN),
      ],
    },
    usage: {
      pieces: { "9101": kaelFight },
      champions: {
        "80": kaelFight,
        "81": { lastMs: now - 200 * DAY_MS, fights: 1, stageId: 0, heroId: 81, typeId: ATHEL },
      },
    },
  };
}

async function open(page: Page, graceSeconds = 4) {
  await page.setViewportSize({ width: 1900, height: 1200 });
  const config = defaultConfigForTest();
  await mockTauri(page, {
    overrides: {
      store_get: dump(Date.now()),
      get_config: { ...config, selection: { grace_seconds: graceSeconds } },
      hero_search: [heroRow(KAEL, "Kael"), heroRow(ATHEL, "Athel"), heroRow(ELHAIN, "Elhain")],
      hero_effects: {
        [KAEL]: { statuses: [], others: ["heal", "extraTurn"] },
        [ATHEL]: { statuses: [], others: ["heal"] },
        [ELHAIN]: { statuses: [], others: [] },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("3 champions")).toBeVisible();
}

test("Last used: the column says when, and the filter narrows to a range", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("table").getByText("3d", { exact: true })).toBeVisible();
  await expect(page.getByRole("table").getByText("6mo", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Never", exact: true }).click();
  await expect(page.getByText("1 of 3 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("table").getByText("Elhain")).toBeVisible();
  await expect(page.getByRole("table").getByText("Kael")).toHaveCount(0);
});

test("Other effects: a champion must do every picked effect", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Heal", exact: true }).click();
  await expect(page.getByText("2 of 3 champions")).toBeVisible();
  await page.getByRole("button", { name: "Grant Extra Turn", exact: true }).click();
  await expect(page.getByText("1 of 3 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("table").getByText("Kael")).toBeVisible();
  await expect(page.getByRole("table").getByText("Athel")).toHaveCount(0);
});

test("Selected only: an unticked row stays for the grace time, then the view turns off", async ({
  page,
}) => {
  await open(page, 1);
  const only = page.getByRole("button", { name: "Selected only" });
  // The table alone: a row's hover plate repeats its name outside it, and
  // the pointer rests on a row whenever the list re-flows under it.
  const table = page.getByRole("table");
  await table.getByText("Kael").first().click();
  await table
    .getByText("Athel")
    .first()
    .click({ modifiers: ["Control"] });
  await only.click();
  await expect(only).toHaveAttribute("aria-pressed", "true");
  await expect(table.getByText("Elhain")).toHaveCount(0);

  // Unticked: still there, wearing the ring, until the grace time ends.
  await table
    .getByText("Athel")
    .first()
    .click({ modifiers: ["Control"] });
  // The pointer off the row: resting on it would hold the ring.
  await page.mouse.move(0, 0);
  await expect(page.getByRole("img", { name: "Leaves soon. Point at it to wait." })).toBeVisible();
  await expect(table.getByText("Athel")).toHaveCount(0);
  await expect(table.getByText("Kael").first()).toBeVisible();

  // Nothing left selected: the toggle switches itself off and all return.
  await table
    .getByText("Kael")
    .first()
    .click({ modifiers: ["Control"] });
  await expect(only).toHaveAttribute("aria-pressed", "false");
  await expect(table.getByText("Elhain")).toBeVisible();
});

test("the gear card's Last used mark names the wearer on hover", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Gear", exact: true }).first().click();
  const mark = page.getByText("3d", { exact: true });
  await expect(mark).toBeVisible();
  await expect(page.getByRole("img", { name: "never", exact: true }).first()).toBeVisible();
  await mark.hover();
  // A titled plate, one fact per line — never one run-on sentence.
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("Last used", { exact: true })).toBeVisible();
  await expect(plate.getByText("Kael", { exact: true })).toBeVisible();
  await expect(plate.getByText("4 battles", { exact: true })).toBeVisible();
});
