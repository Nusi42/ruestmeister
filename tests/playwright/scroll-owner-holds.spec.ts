/**
 * Which box scrolls is the layout's choice, never the subject's
 * (`docs/ui-rules.md`, "One vertical scrollbar in a stack"). On a short
 * desktop window the Optimizer's tab box scrolls and the page does not,
 * whichever team is on screen, and the strip and the box stand where they
 * stood; on a phone the page scrolls, the box grows, and the strip stays
 * pinned under the subject. Neither ever scrolls sideways.
 */
import { expect, test, type Page } from "./fixtures";
import { pickTeamNamed } from "./picker";
import { layoutSettled } from "./settle";
import { mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

const STORE = {
  ...storeWithTeams({
    alpha: teamOf([60, 61], { name: "Alpha" }),
    beta: teamOf([61, 60], { name: "Beta" }),
  }),
  ui: { lastTeamId: "alpha", lastTab: "stats" },
};

/** The strip, the tab box and who scrolls, as numbers. */
async function panes(page: Page) {
  await layoutSettled(page);
  return page.evaluate(() => {
    const r = (el: Element | null) => {
      const b = el?.getBoundingClientRect();
      return b && { y: Math.round(b.y), h: Math.round(b.height) };
    };
    const body = document.querySelector<HTMLElement>("[data-page-body]")!;
    const box = document.querySelector<HTMLElement>("[data-hero]")!;
    return {
      strip: r(document.querySelector('[role=tablist][aria-label="Optimizer views"]')),
      box: r(box),
      bandEnd: Math.round(
        document.querySelector("[data-head-band]")?.getBoundingClientRect().bottom ?? -1,
      ),
      pageScrolls: body.scrollHeight > body.clientHeight + 1,
      // Never sideways: a team's lock beside the picker once hung past the
      // phone's edge.
      pageWide: body.scrollWidth > body.clientWidth + 1,
      boxScrolls:
        /auto|scroll/.test(getComputedStyle(box).overflowY) &&
        box.scrollHeight > box.clientHeight + 1,
    };
  });
}

test("a short desktop window: the tab box scrolls, for either team, in place", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 680 });
  await mockTauri(page, { overrides: { store_get: STORE } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Champion or team" })).toContainText("Alpha");
  const first = await panes(page);
  expect(first.pageScrolls).toBe(false);
  expect(first.pageWide).toBe(false);

  await pickTeamNamed(page, "Beta");
  await expect(page.getByRole("button", { name: "Champion or team" })).toContainText("Beta");
  expect(await panes(page)).toEqual(first);
});

test("a phone: the page scrolls, the box grows, the strip stays", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await mockTauri(page, { overrides: { store_get: STORE } });
  await page.goto("/");
  // A phone's bar keeps the Optimizer behind its More.
  const nav = page.getByRole("navigation");
  await nav.getByRole("button", { name: "More" }).click();
  await page
    .getByRole("presentation")
    .getByRole("button", { name: "Optimizer", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Champion or team" })).toContainText("Alpha");
  for (const team of ["Alpha", "Beta"]) {
    if (team === "Beta") await pickTeamNamed(page, "Beta");
    const p = await panes(page);
    expect(p.pageScrolls, team).toBe(true);
    expect(p.boxScrolls, team).toBe(false);
    expect(p.pageWide, team).toBe(false);
    // Scrolled to the end, the subject's band is still on top and the strip
    // right under it.
    await page.locator("[data-page-body]").evaluate((b) => b.scrollTo(0, b.scrollHeight));
    const end = await panes(page);
    expect(end.bandEnd, team).toBeGreaterThan(0);
    expect(end.strip?.y, team).toBe(end.bandEnd);
    await page.locator("[data-page-body]").evaluate((b) => b.scrollTo(0, 0));
  }
});
