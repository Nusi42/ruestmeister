/**
 * A face nobody on the account stands behind and no battle or stage tells
 * anything real about — a member lent to a team, never met — opens the
 * identity card: portrait, affinity, role, name, faction, and no numbers.
 * A sheet made up at 6★ level 60 is nobody she is
 * ever met as.
 */
import { expect, test } from "./fixtures";
import { mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

const ARBITER = 7770;

test("a member with no real numbers shows only who she is", async ({ page }) => {
  const store = storeWithTeams({
    lent: teamOf([-2, 61], {
      name: "Lent",
      absent: { "-2": { typeId: ARBITER, name: "Arbiter" } },
    }),
  });
  await mockTauri(page, {
    overrides: {
      store_get: store,
      hero_stats: {
        [ARBITER]: {
          hp: 100,
          atk: 80,
          def: 90,
          spd: 111,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
          aura: [],
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: "Champion or team" }).click();
  await page.getByRole("dialog").getByRole("tab", { name: "Team", exact: true }).click();
  // No shipped art for a made-up type: the face is her initials.
  await page.getByRole("menuitem", { name: /Lent/ }).getByText("Ar", { exact: true }).hover();

  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("Arbiter", { exact: true })).toBeVisible();
  // The identity card: what we know of any champion, and nothing more
  // (docs/face-cards.md).
  await expect(page.locator('[data-face-card="kind:identity"]')).toBeVisible();
  // No card: not her type's sheet, nor any stat.
  await expect(plate.getByText("111", { exact: true })).toHaveCount(0);
  await expect(plate.getByText("SPD", { exact: true })).toHaveCount(0);
});
