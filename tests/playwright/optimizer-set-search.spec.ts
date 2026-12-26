/**
 * The Sets tab's set search. The wall of set tiles is how
 * you know where a set SITS, so a search must not reflow it: non-matching tiles
 * DIM in place, they never leave and they are never disabled — a search is how
 * you find a set to click, so the tile under the cursor still takes the click.
 *
 * The query belongs to the TAB, not to a setup: alternatives all show the same
 * wall, and it is a view rather than a setting, so nothing about it is stored.
 */
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { mockTauri, readInvokeLog } from "./tauri-mock";

async function openSetsTab(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Sets", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Sets", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await layoutSettled(page);
}

/** Every set tile: icon-only, so a numbered-value toggle carrying no text.
 *  (`hasText` matches the state overlay too, so a required tile drops out of
 *  this set — the counts below are read before anything is required.) */
function setTiles(page: Page) {
  return page.locator("button[value]").filter({ hasText: /^$/ });
}

/** Set ids from `docs/reference/data/artifact-sets.json`. The tile is icon-only
 *  and names its set on a hover plate, so its `value` (the setKindId) is what
 *  identifies it in the DOM — not an accessible name. */
const SET = { life: 1, speed: 4, lifesteal: 9 } as const;

/** One set's tile, by id. Every setup renders one, so this can match several. */
function setTile(page: Page, id: number) {
  return page.locator(`button[value="${id}"]`);
}

const opacityOf = (locator: ReturnType<Page["locator"]>) =>
  locator.evaluate((el) => getComputedStyle(el).opacity);

/** The fade is a TRANSITION, so a tile read the instant after a keystroke is
 *  somewhere in between — these poll for the settled end state. */
const expectLit = (locator: ReturnType<Page["locator"]>) =>
  expect.poll(() => opacityOf(locator)).toBe("1");
const expectDim = (locator: ReturnType<Page["locator"]>) =>
  expect.poll(async () => Number(await opacityOf(locator))).toBeLessThan(1);

test("a search dims the misses and leaves the wall in place", async ({ page }) => {
  await openSetsTab(page);

  const total = await setTiles(page).count();
  expect(total).toBeGreaterThan(20);

  const search = page.getByPlaceholder("Search sets…");
  await search.fill("life");
  await layoutSettled(page);

  // Not one tile left, and none was disabled — the grid holds its shape.
  expect(await setTiles(page).count()).toBe(total);
  expect(
    await setTiles(page)
      .filter({ has: page.locator(":disabled") })
      .count(),
  ).toBe(0);

  // "life" names exactly three sets, and the summary says so.
  await expect(page.getByText("3 sets match")).toBeVisible();

  // The matches stay at full strength; a miss is faded.
  await expectLit(setTile(page, SET.life).first());
  await expectLit(setTile(page, SET.lifesteal).first());
  const miss = setTile(page, SET.speed).first();
  await expectDim(miss);

  // Clearing the box takes every tile back to full, and the count goes away.
  await search.fill("");
  await layoutSettled(page);
  await expectLit(miss);
  await expect(page.getByText("sets match", { exact: false })).toHaveCount(0);
});

test("the search is case- and space-insensitive, and says when nothing matches", async ({
  page,
}) => {
  await openSetsTab(page);
  const search = page.getByPlaceholder("Search sets…");

  await search.fill("  LIFEsteal ");
  await layoutSettled(page);
  await expect(page.getByText("1 set matches")).toBeVisible();
  await expectLit(setTile(page, SET.lifesteal).first());

  await search.fill("zzz");
  await layoutSettled(page);
  await expect(page.getByText("no set matches")).toBeVisible();
  // Even a total miss keeps the wall: nothing is hidden, everything is dim.
  await expectDim(setTile(page, SET.life).first());
});

test("a dimmed tile still takes a click, and searching stores nothing", async ({ page }) => {
  await openSetsTab(page);
  await page.getByPlaceholder("Search sets…").fill("life");
  await layoutSettled(page);

  // Speed is dimmed — clicking it must still require it (dimmed, not disabled).
  await setTile(page, SET.speed).first().click();
  const menu = page.getByRole("menuitem");
  if ((await menu.count()) > 0)
    await menu
      .filter({ hasText: /pieces/ })
      .first()
      .click();
  await expect(setTile(page, SET.speed).first()).toContainText("required");

  // The query is a VIEW: it reached no settings write of its own. (The require
  // above does write, so the assertion is about what the payload SAYS.)
  const writes = (await readInvokeLog(page)).filter(
    (c) => c.command.startsWith("store_save_ui") || c.command === "store_save_preset",
  );
  for (const w of writes) expect(JSON.stringify(w.args)).not.toContain("life");
});

test("one search covers every set setup", async ({ page }) => {
  await openSetsTab(page);

  await page.getByRole("button", { name: "Add alternative" }).click();
  await layoutSettled(page);
  // Two walls now — the same sets twice.
  const lifes = setTile(page, SET.life);
  expect(await lifes.count()).toBe(2);

  await page.getByPlaceholder("Search sets…").fill("life");
  await layoutSettled(page);

  // One box, and BOTH walls answer it: there is no second search to type into.
  expect(await page.getByPlaceholder("Search sets…").count()).toBe(1);
  for (const tile of await lifes.all()) await expectLit(tile);
  for (const tile of await setTile(page, SET.speed).all()) await expectDim(tile);
});
