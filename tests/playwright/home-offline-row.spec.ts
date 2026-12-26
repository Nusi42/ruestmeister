/**
 * Home's offline card: the launch/attach row.
 *
 * Each button swaps its label while its action runs ("Start game" →
 * "Starting game…"). The labels are different lengths, so a button that sized
 * itself to the current label would resize on click and shove its neighbours
 * sideways. The row must hold still.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test } from "./fixtures";
import { layoutSettled } from "./settle";
import { SLOW, mockTauri } from "./tauri-mock";

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** The offline row's buttons, as {label, x, width} boxes. */
async function buttonBoxes(page: import("@playwright/test").Page) {
  await layoutSettled(page);
  return page.locator(".MuiButton-root").evaluateAll((els) =>
    els
      .filter((e) => /game|bridge|attach/i.test(e.textContent ?? ""))
      .map((e) => {
        const r = e.getBoundingClientRect();
        return { text: (e.textContent ?? "").trim(), x: Math.round(r.x), w: Math.round(r.width) };
      }),
  );
}

test("clicking Start game does not resize the button or move the row", async ({ page }) => {
  await mockTauri(page, {
    overrides: { bridge_health: OFFLINE, game_launch: SLOW },
  });
  await page.goto("/");

  const before = await buttonBoxes(page);
  // Two, not three: installing the bridge is no longer something the user is
  // asked to do — the startup check does it (see home-bridge-check.spec.ts).
  expect(before).toHaveLength(2);

  await page.getByRole("button", { name: "Start game" }).click();
  // The click landed: the button now reads as busy.
  await expect(page.getByRole("button", { name: "Starting game…" })).toBeVisible();

  const after = await buttonBoxes(page);
  expect(after.map((b) => b.w)).toEqual(before.map((b) => b.w));
  expect(after.map((b) => b.x)).toEqual(before.map((b) => b.x));
});
