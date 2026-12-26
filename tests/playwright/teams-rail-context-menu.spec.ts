/**
 * Right-clicking a team in the Teams rail opens its Rename / Delete menu
 * — the same two verbs the header's ⋯ offers, reached
 * from the list that holds every team rather than only from the one on
 * screen. The right-click SELECTS the row first, so the menu always acts on
 * the team the page shows.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

const TEAMS = {
  order: ["t1", "t2"],
  teams: {
    t1: { name: "CB team", color: "#4dd0c0", entries: {}, plan: null },
    t2: { name: "Dungeon team", color: "#4dd0c0", entries: {}, plan: null },
  },
};

async function openTeams(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("CB team").first()).toBeVisible();
}

/** The rail row of a team — the button whose text is exactly the name. */
const railRow = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}`) }).first();

test("right-click on a rail row opens Rename, prefilled with THAT team's name", async ({
  page,
}) => {
  await openTeams(page);
  // The second team, while the first is the one shown — so "prefilled with
  // that team's name" is distinguishable from "prefilled with the shown one".
  await railRow(page, "Dungeon team").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await expect(page.getByRole("dialog").getByLabel("Team name")).toHaveValue("Dungeon team");
});

test("right-click on a rail row offers Delete, which still asks", async ({ page }) => {
  await openTeams(page);
  await railRow(page, "Dungeon team").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete team" }).click();
  await acceptConfirm(page, "Delete");

  await expect
    .poll(async () => {
      const write = (await readInvokeLog(page))
        .filter((c) => c.command === "store_save_teams")
        .at(-1);
      return (write?.args?.teams as { order: string[] } | undefined)?.order;
    })
    .toEqual(["t1"]);
  await expect(page.getByText("Dungeon team")).toHaveCount(0);
});

/**
 * Enter commits the rename, the way it already did in the "new team" and
 * "name a group" dialogs — this one was the odd one out and silently ate the
 * key, so a name typed and confirmed the obvious way was simply lost.
 */
test("Enter saves the rename, without reaching for the button", async ({ page }) => {
  await openTeams(page);
  await railRow(page, "Dungeon team").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename" }).click();

  const field = page.getByRole("dialog").getByLabel("Team name");
  await field.fill("Clan Boss");
  await field.press("Enter");

  // The dialog closes and the new name is what the store is asked to keep.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => {
      const write = (await readInvokeLog(page))
        .filter((c) => c.command === "store_save_teams")
        .at(-1);
      const teams = (write?.args?.teams as { teams: Record<string, { name: string }> } | undefined)
        ?.teams;
      return teams?.t2?.name;
    })
    .toBe("Clan Boss");
});

/** An empty name is refused the same way the Save button refuses it: Enter
 *  must not be a back door to a nameless team. */
test("Enter on an empty name does nothing", async ({ page }) => {
  await openTeams(page);
  await railRow(page, "Dungeon team").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename" }).click();

  const field = page.getByRole("dialog").getByLabel("Team name");
  await field.fill("   ");
  await field.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
});
