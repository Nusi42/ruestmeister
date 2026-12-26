/**
 * The Teams screen's member list is the CHAMPION TABLE's own rows and cells,
 * not a lookalike. A member is a champion: the same
 * columns, the same identity cell, the same portrait cell — plus the one
 * column only a saved team has, its gear state.
 */
import { expect, test } from "./fixtures";
import { artifactRow, championRow, DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** Slots 2-7, worn and saved alike: a saved gear that leaves a usable slot
 *  empty has a state of its own. */
const FILL = { "2": 9012, "3": 9013, "4": 9014, "5": 9015, "6": 9016, "7": 9017 };
const fillRows = Object.entries(FILL).map(([slot, id]) => artifactRow(id, Number(slot)));

/** A one-member team. `saved` is the piece the SNAPSHOT names; champion 60
 *  wears 9001 — so passing 9001 is an in-sync member and 9002 a drifted one. */
function teamDump(saved: number) {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 1), ...fillRows] },
    champions: {
      champions: [
        championRow(60, 1001, { "1": 9001, ...FILL }),
        championRow(61, 1002, { "1": 9002 }),
      ],
    },
    teams: {
      order: ["t1"],
      teams: {
        t1: {
          id: "t1",
          name: "CB team",
          color: null,
          entries: { "60": { savedAt: 1_700_000_000_000, gear: { "1": saved, ...FILL } } },
          plan: null,
        },
      },
    },
  };
}

async function openTeam(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, { overrides: { store_get: teamDump(9002) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  await expect(page.getByText("CB team").first()).toBeVisible();
}

test("the member table is the champion table's columns, plus the gear state", async ({ page }) => {
  await openTeam(page);
  await page.getByRole("button", { name: "Table with stats" }).click();

  // The champion table's own header, verbatim — if these drift apart, the two
  // lists have stopped being one.
  for (const col of ["Champion", "Lv", "HP", "ATK", "DEF", "SPD", "eHP", "Relic", "Tags"]) {
    await expect(page.getByRole("columnheader", { name: col, exact: true })).toBeVisible();
  }
  // The one column a roster row cannot carry.
  await expect(page.getByRole("columnheader", { name: "State", exact: true })).toBeVisible();

  // A real table row, with the shared identity cell in it.
  await expect(page.getByRole("row").filter({ hasText: "Kael" })).toBeVisible();
});

test("the member grid is the roster's portrait cell, plus the gear state", async ({ page }) => {
  await openTeam(page);
  await page.getByRole("button", { name: "Portraits only" }).click();

  // No table at all in the grid view, and the champion is still there — drawn
  // by the same cell the Champions screen's grid uses.
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(page.getByText("Kael", { exact: false }).first()).toBeVisible();
  // The gear state rides the cell: this member's saved piece has drifted.
  await expect(page.getByLabel(/drifted/i).first()).toBeVisible();
});

test("the three views switch in place and keep the team", async ({ page }) => {
  await openTeam(page);
  for (const view of ["Portraits only", "Table with stats", "Full cards"]) {
    await page.getByRole("button", { name: view }).click();
    await expect(page.getByText("Kael", { exact: false }).first()).toBeVisible();
  }
  // The card view is the one that carries the member's own actions.
  await expect(page.getByRole("button", { name: "Equip", exact: true })).toBeVisible();
});
