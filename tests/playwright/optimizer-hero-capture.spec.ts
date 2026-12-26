/**
 * Selecting a champion RE-READS her sheets from the game.
 *
 * The sync cannot see every change: the roster row it diffs against carries
 * level, rank, gear and location and says nothing about MASTERIES, so a
 * champion whose picks moved since her last capture looks unchanged and keeps
 * a stale sheet forever (Rhaia the Mourned, 15
 * masteries in game, none in the app). The per-hero read that fixes it is a
 * backend command whose call site was lost in a refactor and which nothing
 * exercised — hence this spec.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The store knows one mastery for her; the game, four. */
const STORED_MASTERIES = [500112];
const LIVE_MASTERIES = [500112, 500121, 500132, 500143];

test("a selected champion takes her masteries from the game, not the last sync", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      store_get: storeWithMasteries(),
      store_capture_hero: { masteryIds: LIVE_MASTERIES },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  await expect(page.getByText(`${LIVE_MASTERIES.length} picks`)).toBeVisible();
  // …and the stale count is gone, not merely joined.
  await expect(page.getByText(`${STORED_MASTERIES.length} picks`)).toHaveCount(0);
});

test("the roster row is the mastery source — a stale capture never wins", async ({ page }) => {
  // The roster read happens every sync; a capture is reused until something on
  // the row moves. Now that the row carries the ids, they are the truth.
  const dump = storeWithMasteries();
  const rows = (dump.champions as { champions: Record<string, unknown>[] }).champions;
  rows[0].masteries = LIVE_MASTERIES;
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  await expect(page.getByText(`${LIVE_MASTERIES.length} picks`)).toBeVisible();
});

test("a read that lands on nothing leaves the stored sheets alone", async ({ page }) => {
  await mockTauri(page, {
    // The default `store_capture_hero` is null — a champion the calculators
    // could not read. Her stored picks must survive that.
    overrides: { store_get: storeWithMasteries() },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  await expect(
    page.getByText(
      `${STORED_MASTERIES.length} ${STORED_MASTERIES.length === 1 ? "pick" : "picks"}`,
    ),
  ).toBeVisible();
});

/** The default dump with a mastery capture on the selected champion. */
function storeWithMasteries() {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: { "60": { masteryIds: STORED_MASTERIES, masteries: { Attack: 75 } } },
  };
  return dump;
}
