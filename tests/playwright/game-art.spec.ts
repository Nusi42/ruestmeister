/**
 * THE INSTALLED GAME'S PICTURES (`shippedArt.ts`, `pictures.rs`): the page asks
 * for one by its address, never the running game; one that does not load falls
 * back to the running game's. And the header says how far a long read of the
 * account is.
 */
import { SYNC_PROGRESS_EVENT } from "../../src/appEvents";
import { expect, test } from "./fixtures";
import { emitTauriEvent, mockTauri, readInvokeLog, storeWithChampions } from "./tauri-mock";

test("the bar shows how far the read is, and leaves with it", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  const bar = page.getByTestId("sync-progress");
  await expect(page.getByTestId("sync-chip")).toBeVisible();
  await expect(bar).toHaveCount(0);
  await emitTauriEvent(page, SYNC_PROGRESS_EVENT, {
    phase: "gear",
    done: 3000,
    total: 9000,
    share: 0.125,
  });
  await expect(bar).toHaveText("12%");
  await bar.hover();
  await expect(page.getByRole("tooltip")).toContainText("Gear: 3000 of 9000");
  await emitTauriEvent(page, SYNC_PROGRESS_EVENT, {
    phase: "stats",
    done: 750,
    total: 1500,
    share: 0.7,
  });
  await expect(bar).toHaveText("70%");
  await emitTauriEvent(page, SYNC_PROGRESS_EVENT, null);
  await expect(bar).toHaveCount(0);
});

const TYPE = 999_990; // no champion of the game's, so no build ships a picture
const ART = "http://gameart.localhost/00ff";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

for (const there of [true, false])
  test(`a portrait of the installed game ${there ? "is drawn from its files" : "that does not load is asked of the running game"}`, async ({
    page,
  }) => {
    await page.route("http://gameart.localhost/**", (route) =>
      there
        ? route.fulfill({ contentType: "image/png", body: PIXEL })
        : route.fulfill({ status: 404 }),
    );
    await mockTauri(page, {
      overrides: {
        game_pictures: { kinds: { champs: { [TYPE]: "00ff" } } },
        store_get: storeWithChampions([{ id: 4242, typeId: TYPE, name: "Test Champion" }]),
      },
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Champions", exact: true }).first().click();
    const asked = async () =>
      (await readInvokeLog(page)).filter(
        (c) => c.command === "icon" && c.args.kind === "hero" && c.args.id === String(TYPE),
      ).length;
    if (there) {
      await expect(page.locator(`img[src="${ART}/champs/${TYPE}.png"]`).first()).toBeVisible();
      expect(await asked()).toBe(0);
    } else await expect.poll(asked).toBeGreaterThan(0);
  });
