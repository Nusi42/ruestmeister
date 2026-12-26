/**
 * A PICK LIST FILTERS ITSELF (the battle plan's team
 * picker, and other lists, had no filter at all). A `PickMenu` that wires no
 * filter of its own still grows the box once it is long, and narrows its
 * rows by name and detail line; Enter takes the one row left, and the list
 * opens unfiltered again. The routine picker is such a list.
 */
import { expect, test } from "./fixtures";
import { byArg, DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { openPage } from "./nav";

const NAMES = [
  "Dragon",
  "Spider",
  "Fire Knight",
  "Ice Golem",
  "Clan Boss",
  "Hydra",
  "Arena",
  "Tower",
  "Forest",
];

test("a list without a filter of its own filters by its rows", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: NAMES.map((name, i) => ({
            id: `r${i}`,
            name,
            steps: [],
            cantStart: "skip",
            gemsPerDay: 0,
          })),
          currentId: "r0",
        },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Dragon" }).click();
  const menu = page.getByRole("menu");
  const box = menu.getByPlaceholder("Filter");
  await expect(menu.getByRole("menuitem")).toHaveCount(NAMES.length);

  await box.fill("golem");
  await expect(menu.getByRole("menuitem", { name: /Ice Golem/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Spider/ })).toHaveCount(0);

  await box.fill("nothing like it");
  await expect(menu.getByText("Nothing matches")).toBeVisible();

  // Enter takes the one row left.
  await box.fill("hyd");
  await box.press("Enter");
  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "Hydra" })).toBeVisible();

  // It opens unfiltered again.
  await page.getByRole("button", { name: "Hydra" }).click();
  await expect(page.getByRole("menu").getByPlaceholder("Filter")).toHaveValue("");
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveCount(NAMES.length);
});

test("rows drawn by a wrapper filter too: the Who-wears-it dialog's teams", async ({ page }) => {
  // `TeamPickRows` draws the rows, not the list itself: each row matches
  // on its own, so the list needs no filter wired.
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.teams = {
    order: NAMES.map((_, i) => `p${i}`),
    teams: Object.fromEntries(
      NAMES.map((name, i) => [
        `p${i}`,
        { name, color: "#4dd0c0", entries: { "61": { savedAt: 1, gear: {} } } },
      ]),
    ),
  };
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear", exact: true }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "+ Add" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Who wears it" });
  await dialog.getByRole("tab", { name: "Team" }).click();
  const rows = dialog.getByRole("menuitem");
  await expect(rows).toHaveCount(NAMES.length);

  await dialog.getByPlaceholder("Filter").fill("golem");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Ice Golem");

  await dialog.getByPlaceholder("Filter").fill("nothing like it");
  await expect(dialog.getByText("Nothing matches")).toBeVisible();
  // Only the "Nothing matches" row stands: no team is left.
  await expect(rows).toHaveCount(1);

  await dialog.getByPlaceholder("Filter").fill("");
  await expect(rows).toHaveCount(NAMES.length);
});
