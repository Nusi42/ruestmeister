/**
 * AN ENEMY'S CLAN ON A BATTLE ROW: the clan tag the enemy list showed when
 * the battle was picked stands beside their name — on the Routine page's
 * Today card while the battle plays and once it is kept, and on Arena
 * stats' Battles tab. A battle kept without one shows none.
 */
import { expect, test } from "./fixtures";
import { byArg, mockTauri, slow } from "./tauri-mock";
import { addStep } from "./menus";
import { openPage } from "./nav";

const team = (k: number) => [7500 + k, 3560 + k, 9000 + k, 4100 + k];
const kept = (id: string, enemyName: string, enemyClan?: string) => ({
  id,
  kind: "classic",
  atMs: Date.now() - 60_000,
  enemyId: id === "b1" ? 101 : 102,
  enemyName,
  ...(enemyClan ? { enemyClan } : {}),
  enemyTeams: [team(0)],
  enemyPower: 120_000,
  enemyAccountPower: 3_000_000,
  teams: [{ id: 201, name: "Speed" }],
  myPower: 110_000,
  won: true,
  points: 20,
  rounds: [],
  chance: 0.6,
  how: "auto",
});

test("a kept battle's row names the enemy's clan, Today and Battles alike", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: {
          battles: [kept("b2", "Plain Enemy"), kept("b1", "Clan Enemy", "QRX")],
          avoided: [],
          gems: [],
        },
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [{ id: "s1", k: "arena", kind: "classic", teamIds: [201] }],
            },
          ],
          currentId: "r1",
        },
        legLog: { legs: {} },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  const rows = page.getByTestId("leg-log").locator("[data-battle-row]");
  await expect(rows).toHaveCount(2);
  const tagged = rows.filter({ hasText: "Clan Enemy" });
  await expect(tagged.getByText("[QRX]", { exact: true })).toBeVisible();
  // No clan kept: no tag, nor an empty pair of brackets.
  await expect(rows.filter({ hasText: "Plain Enemy" }).getByText(/\[/)).toHaveCount(0);

  await openPage(page, "Arena stats");
  await page.getByRole("tab", { name: "Battles" }).click();
  await expect(
    page.locator("[data-battle-row]").filter({ hasText: "Clan Enemy" }).getByText("[QRX]"),
  ).toBeVisible();
});

test("a playing arena leg's row names the enemy's clan from the list", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: [{ id: 201, name: "Speed", position: 1, heroIds: [60, 61] }],
      place_gate: { open: true, level: null },
      background_state: { active: false },
      arena_board: {
        kind: "classic",
        enemies: [0, 1, 2].map((row) => ({
          row,
          userId: 900 + row,
          name: `Enemy ${row + 1}`,
          clan: "QRX",
          teamPower: 120_000,
          accountPower: 3_000_000,
          status: "none",
          playable: true,
          teams: [team(row)],
        })),
        freeRefresh: false,
        freeRefreshIn: "12m 30s",
        freeRefreshSecs: 750,
        refreshGems: 40,
        tokens: 10,
      },
      // The run holds while the enemy's picker opens: the battle has begun.
      arena_open_enemy: slow(null, 600_000),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Classic Arena");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "Speed" }).check();
  await dialog.getByRole("button", { name: "Save step" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();

  const row = page.getByTestId("leg-log").locator("[data-battle-row]");
  await expect(row.getByLabel("Playing", { exact: true })).toHaveCount(1);
  await expect(row.getByText("[QRX]", { exact: true })).toBeVisible();
});
