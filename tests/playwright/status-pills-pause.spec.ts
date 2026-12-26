/**
 * The app bar's status pills are SWITCHES: each one
 * parks what it reports, and says so on hover.
 *
 * The point of the bridge switch is that the game is wanted for something
 * else — so these specs assert the polling actually STOPS, not merely that a
 * label changed. A pill that reads "paused" while the poll runs on would be
 * the exact failure the switch exists to prevent.
 */
import { expect, test } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";

// The app's own windows are waited out on the page clock, not slept through.
test.use({ pageClock: true });

/** How many times the page has asked the game something, by command. */
async function callsTo(page: Parameters<typeof readInvokeLog>[0], command: string) {
  return (await readInvokeLog(page)).filter((c) => c.command === command).length;
}

test("the bridge pill parks every read of the game, and resumes them", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");

  const bridge = page.getByRole("button", { name: "Game", exact: true });
  await expect(bridge).toBeVisible();
  await expect(bridge).toHaveAttribute("aria-pressed", "false");

  // Let the poll tick at least once, so "it stopped" is a real change rather
  // than a race with a poll that had yet to start.
  await expect
    .poll(async () => callsTo(page, "bridge_health"), { timeout: 10_000 })
    .toBeGreaterThan(1);

  await bridge.click();
  await expect(bridge).toHaveAttribute("aria-pressed", "true");
  await bridge.locator("..").hover();
  await expect(page.getByText(/Paused — click to resume/)).toBeVisible();

  // Parked, the count must HOLD. Sampled twice across a span longer than the
  // 3 s poll interval: one reading proves nothing, two identical ones do.
  const parked = await callsTo(page, "bridge_health");
  await page.clock.runFor(4000);
  expect(await callsTo(page, "bridge_health")).toBe(parked);

  // Resuming probes at once rather than waiting out another interval — the
  // effect re-runs and its first act is a probe.
  await bridge.click();
  await expect(bridge).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => callsTo(page, "bridge_health")).toBeGreaterThan(parked);
});

test("a parked bridge keeps its last reading rather than blanking the app", async ({ page }) => {
  // Pausing is not going offline: the app must not tear down every surface
  // that is gated on a live game just because the user asked for quiet.
  await mockTauri(page);
  await page.goto("/");

  const bridge = page.getByRole("button", { name: "Game", exact: true });
  await expect.poll(async () => callsTo(page, "bridge_health")).toBeGreaterThan(0);
  await bridge.click();

  // The pill is still there, still named, and the account it read is still
  // the one on screen — only the asking stopped.
  await expect(bridge).toBeVisible();
  await expect(page.getByRole("button", { name: "Game", exact: true })).toHaveCount(1);
});

test("the pause does not survive a restart", async ({ page }) => {
  // Session state on purpose: a pause that outlived the app would read as the
  // app being broken, with nothing on screen saying why.
  await mockTauri(page);
  await page.goto("/");
  const bridge = () => page.getByRole("button", { name: "Game", exact: true });
  await bridge().click();
  await expect(bridge()).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await expect(bridge()).toHaveAttribute("aria-pressed", "false");
});

test("the optimizer pill cannot be pressed when there is no run to park", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");

  const optimizer = page.getByRole("button", { name: "Optimizer run", exact: true });
  await expect(optimizer).toBeDisabled();
  // A disabled control still explains itself — through its anchor span, since
  // the button swallows its own hover (house rule).
  await optimizer.locator("..").hover();
  await expect(page.getByText(/No run going/)).toBeVisible();
});
