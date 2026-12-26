/**
 * The app boots against the mocked backend and its shell obeys the house
 * rules. If this spec fails, the harness itself is broken — read it before
 * trusting any other failure.
 */
import { expect, test } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";

test.beforeEach(async ({ page }) => {
  await mockTauri(page);
});

test("boots and renders the sidebar", async ({ page }) => {
  await page.goto("/");
  // The nav is the app: if it painted, React mounted and the Tauri mock held.
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Optimizer", exact: true })).toBeVisible();
});

test("boots with no console errors", async ({ page }) => {
  // CONSOLE errors only — an uncaught throw is the crash guard's job (an auto
  // fixture in ./fixtures, applied to every spec), and watching for it twice
  // would just report the same failure from two places.
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  expect(errors, `console errors on boot:\n${errors.join("\n")}`).toEqual([]);
});

test("a page is named exactly once — the app-bar title", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  // The app bar names the page in the shared gold-caps voice (SectionTitle:
  // a Typography variant="overline", NOT a heading role — the whole window
  // has no <h*> by design).
  const named = page.getByText("Champions", { exact: true });

  // Exactly two: the sidebar's nav entry and the app-bar title. A third would
  // mean a full-page collection passed `title` to CollectionHeader and named
  // itself again — the regression the "a page is named ONCE" rule forbids.
  await expect(named).toHaveCount(2);
});

test("reads the backend but never writes it on a read-only walk", async ({ page }) => {
  await page.goto("/");
  // Through the NAV RAIL, not "any button with this word on it": a page's
  // own content says these words too (Gear's table sorts by a "Gear"
  // column), so an unscoped name walks into whatever the last page drew.
  for (const label of ["Champions", "Gear", "Battle", "Settings"]) {
    await page.getByRole("navigation").getByRole("button", { name: label }).click();
  }

  // Mirrors the project's read-only rule: browsing must never reach a
  // state-changing command. A regression here means a screen started
  // mutating on mount.
  const written = (await readInvokeLog(page))
    .map((c) => c.command)
    .filter((c) =>
      /^(execute_|navigate|open_dungeon|test_battle|battle_cast|battle_flick|battle_give_up|queue_|game_launch|game_attach)/.test(
        c,
      ),
    );
  expect(written, `unexpected write commands: ${written.join(", ")}`).toEqual([]);
});
