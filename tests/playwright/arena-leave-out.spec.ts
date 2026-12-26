/**
 * Arena stats → Matchups: an enemy champion's leave-out is a glyph at the
 * end of their name cell, and a row of her right-click menu. It waits for
 * the row's pointer; one click leaves them out, and while they are out it
 * shows, lit, without pointing; one more click counts them again.
 * `LEAVE_OUT_SHOTS=<dir>` also writes the pictures of each state.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { openPage, openViewTab } from "./nav";
import { byArg, DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoArenaLog,
  demoBoard,
  demoGameHeroSearch,
  demoClock,
  demoStore,
} from "./demo-account";

test.use({ viewport: { width: 1600, height: 960 }, colorScheme: "dark" });

async function boot(page: Page) {
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const now = await demoClock(page);
  await mockTauri(page, {
    overrides: {
      store_get: demoStore(),
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: now - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: demoBoard(),
      hero_search: demoGameHeroSearch(),
      store_load_family: byArg("family", { arenaLog: demoArenaLog(now), routines: null }),
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  await openPage(page, "Arena stats");
  await openViewTab(page, "Matchups");
}

const SHOTS = process.env.LEAVE_OUT_SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  // A hover fades in and out: the picture waits for it to settle.
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/final-after-${name}.png` });
}

test("a matchup row's glyph and menu leave a champion out and count them back", async ({
  page,
}) => {
  await boot(page);
  // Every row's glyph, shown or waiting; the second row's name cell holds it.
  const glyph = page.locator('button[aria-label="Leave out of win chance"]').nth(1);
  const cell = glyph.locator("xpath=ancestor::div[contains(@class,'MuiStack-root')][1]");
  await expect(glyph).toBeAttached();
  await expect(glyph).toBeHidden();
  await shot(page, "rest");

  // The same verb is a row of the champion's right-click menu, among her
  // others: never a menu of one row.
  await cell.click({ button: "right", position: { x: 90, y: 10 } });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /Leave out of win chance/ })).toBeVisible();
  expect(await menu.getByRole("menuitem").count()).toBeGreaterThan(1);
  await shot(page, "menu");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await cell.hover({ position: { x: 90, y: 10 } });
  await expect(glyph).toBeVisible();
  await shot(page, "pointed");
  await glyph.hover();
  await expect(page.getByRole("tooltip")).toContainText("Their battles stay listed.");
  await shot(page, "hover");

  await glyph.click();
  await expect(glyph).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(1000, 24);
  // Left out, it stays in sight without the pointer or the focus.
  await glyph.blur();
  await expect(glyph).toBeVisible();
  await shot(page, "leftout");
  await cell.click({ button: "right", position: { x: 90, y: 10 } });
  await expect(menu.getByRole("menuitem", { name: /Count in win chance again/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await glyph.click();
  await expect(glyph).toHaveAttribute("aria-pressed", "false");
  // Counted again, it waits once more: the focus kept it in sight.
  await page.mouse.move(1000, 24);
  await glyph.blur();
  await expect(glyph).toBeHidden();
});
