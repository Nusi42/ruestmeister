/**
 * A ROW'S HOVER SHUTS WHEN THE POINTER LEAVES, even through one of its faces:
 * a face's card holds the row's plate shut while it is open, and a pointer
 * that left meanwhile used to bring the plate back for good once the card
 * shut (the Routine page's Today card).
 */
import { expect, test } from "./fixtures";
import { byArg, mockTauri } from "./tauri-mock";
import { openPage } from "./nav";

test("a battle row's plate lists its facts and shuts once the pointer leaves", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: {
          battles: [
            {
              id: "b1",
              kind: "classic",
              atMs: Date.now() - 60_000,
              enemyId: 101,
              enemyName: "Hovered Enemy",
              enemyTeams: [[3560, 9000]],
              enemyPower: 300_000,
              enemyAccountPower: 5_000_000,
              // A long name: the words plate is wider than any card.
              teams: [{ id: 201, name: "Speed ".repeat(40).trim() }],
              myPower: 870_000,
              won: true,
              points: 8,
              rounds: [],
              chance: 0.6,
              tryN: 1,
              how: "auto",
            },
          ],
          avoided: [],
          gems: [],
        },
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [{ id: "s2", k: "arena", kind: "classic", teamIds: [201] }],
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
  // The facts ride on the row's time, the enemy's name being the row's own.
  const row = page.getByTestId("leg-log").locator("[data-battle-row]");
  await expect(row.getByText("Hovered Enemy")).toBeVisible();
  await row.getByText(/^\d{1,2}:\d{2}/).hover();
  const plate = page.getByRole("tooltip");
  // One fact per line, never a "·" run-on.
  await expect(plate.getByRole("listitem")).toHaveText([
    /^Team power /,
    /^Account power /,
    "Try 1",
    "8 points",
  ]);

  // Through a face, then off the row. The facts belong to the time, so the
  // face's card stands alone at its own width, the row's long words not
  // riding above it.
  await page.getByTestId("leg-log").locator("img").first().hover();
  const papers = plate.locator(".MuiPaper-root");
  await expect(papers).toHaveCount(1);
  expect((await papers.first().boundingBox())!.width).toBeLessThan(400);
  await page.mouse.move(1, 1);
  await expect(plate).toHaveCount(0);
});
