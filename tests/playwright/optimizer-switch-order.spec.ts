/**
 * What a champion switch asks the backend, and in what ORDER.
 *
 * Four background fetches follow a selection. Three are plain store reads —
 * `optimizer_pool_preview`, `optimizer_skill_profile` and
 * `optimizer_effect_rows` are synchronous `fn`s Rust-side — and they are what
 * draws the champion's skills and the target she is scored against. The
 * fourth, `optimizer_stat_ceilings`, is `spawn_blocking` and runs eight
 * single-stat ghost SEARCHES plus a time-capped eHP ghost.
 *
 * Issued together, the search went first and the user waited on the wrong
 * thing ("his skill and the enemy/target is only
 * updated like a second later"). Two things fix it and both are pinned here:
 * the reads are not fired twice, and the search yields to them.
 */
import { expect, test } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";
import { SUBJECT_BUTTON } from "./picker";

// The app's own windows are waited out on the page clock, not slept through.
test.use({ pageClock: true });

/** The four fetches a selection triggers, in the order they were issued. */
async function switchToAthel(page: import("@playwright/test").Page) {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  // Let the page settle on the champion it opens with (Kael) before switching.
  await page.clock.runFor(1500);
  const before = (await readInvokeLog(page)).length;

  const open = page.getByRole("button", { name: SUBJECT_BUTTON }).first();
  await open.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Athel", { exact: false }).first().dblclick();
  await expect(dialog).toBeHidden();
  await page.clock.runFor(2500);

  return (await readInvokeLog(page))
    .slice(before)
    .map((e) => e.command)
    .filter((c) =>
      [
        "optimizer_pool_preview",
        "optimizer_skill_profile",
        "optimizer_effect_rows",
        "optimizer_stat_ceilings",
      ].includes(c),
    );
}

test("the ghost SEARCH is issued after every cheap read", async ({ page }) => {
  const seq = await switchToAthel(page);
  const firstGhost = seq.indexOf("optimizer_stat_ceilings");
  expect(firstGhost).toBeGreaterThan(-1);
  // Every read appears before the first ghost run — nothing the user is
  // actually looking at waits behind a search.
  for (const read of [
    "optimizer_pool_preview",
    "optimizer_skill_profile",
    "optimizer_effect_rows",
  ]) {
    expect(seq.indexOf(read)).toBeGreaterThan(-1);
    expect(seq.indexOf(read)).toBeLessThan(firstGhost);
  }
});

test("a switch asks for each thing once", async ({ page }) => {
  const seq = await switchToAthel(page);
  // One request per read. `championId` and the champion's settings land in the
  // same commit today, so nothing here fires twice — this pins that, because
  // a selection path that split them across two renders would fetch each read
  // once against the PREVIOUS champion's scenario and once against hers, and
  // the wasted answer is invisible except as a wait.
  expect(seq.filter((c) => c === "optimizer_skill_profile")).toHaveLength(1);
  expect(seq.filter((c) => c === "optimizer_effect_rows")).toHaveLength(1);
  expect(seq.filter((c) => c === "optimizer_pool_preview")).toHaveLength(1);
  // The ceilings chain is deliberately TWO calls: the eight stat ghosts land
  // first and show, then the time-capped eHP ghost follows.
  expect(seq.filter((c) => c === "optimizer_stat_ceilings")).toHaveLength(2);
});
