/**
 * The in-game lock from the champion menu (`src/champLock.tsx`): the row
 * sends the lock for the champion it was opened on, then syncs; it is dead
 * while the game is not connected.
 */
import { expect, test } from "./fixtures";
import { openPage } from "./nav";
import { mockTauri, readInvokeLog } from "./tauri-mock";

test("the champion menu locks a champion in the game, then syncs", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockTauri(page);
  await page.goto("/");
  await openPage(page, "Champions");
  await page.getByRole("row").filter({ hasText: "Kael" }).click({ button: "right" });
  const row = page.getByRole("menuitem", { name: /^(Lock|Unlock) in the game/ });
  const lock = (await row.textContent())!.startsWith("Lock");
  await row.click();
  await expect
    .poll(async () => {
      const log = await readInvokeLog(page);
      const at = log.findIndex((c) => c.command === "set_hero_locks");
      return at < 0
        ? null
        : {
            args: log[at]!.args,
            synced: log.slice(at).some((c) => c.command === "store_sync"),
          };
    })
    .toEqual({ args: { account: "test-social-1", heroIds: [60], lockedOn: lock }, synced: true });
});

test("the lock is dead while the game is not connected", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockTauri(page, { overrides: { bridge_health: { state: "offline" } } });
  await page.goto("/");
  await openPage(page, "Champions");
  await page.getByRole("row").filter({ hasText: "Kael" }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /^(Lock|Unlock) in the game/ })).toBeDisabled();
});
