/**
 * Stage-picker helpers shared by the specs that drive it.
 *
 * The rail's areas COLLAPSE: 14 areas over 73 regions
 * is a scroll with no shape, so only the area holding the pick the dialog
 * opened on starts expanded. Every spec that reaches for a region therefore
 * has to open its area first — which is exactly the kind of step that, copied
 * into each spec, drifts.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";

/**
 * The rail's disclosure header for an area. `DisclosureTitle` names itself
 * explicitly, so the area's name IS the accessible name — the ◆ its title
 * draws and the region count beside it stay out of it.
 *
 * `aria-expanded` is what separates a header from a place: an area and its one
 * region can share a name outright (the Demon Lord area holds the Demon Lord
 * region), so matching on the name alone is ambiguous by construction.
 */
export function areaHeader(dialog: Locator, area: string): Locator {
  return dialog
    .getByRole("button", { name: area, exact: true })
    .and(dialog.locator("[aria-expanded]"));
}

/** A place in the rail — the same disambiguation from the other side. A
 *  place is a rail row (`NavRow`), which says it is the picked one with
 *  `aria-current`. */
export function regionButton(dialog: Locator, region: string): Locator {
  return dialog
    .getByRole("button", { name: region, exact: true })
    .and(dialog.locator(":not([aria-expanded])"));
}

/**
 * Pick a region, opening its area first if it is folded away.
 *
 * Idempotent about the fold: an area that is already open (the one a stored
 * pick reopened on) is left alone rather than toggled shut.
 */
export async function pickRegion(dialog: Locator, area: string, region: string): Promise<void> {
  const target = regionButton(dialog, region);
  if (!(await target.isVisible().catch(() => false))) {
    await areaHeader(dialog, area).click();
  }
  await expect(target).toBeVisible();
  // The picker fetches its 1 MB of line-ups when it opens, and has no
  // champion to pick before: a page load, not part of the next click.
  await dialog
    .page()
    .waitForFunction(
      () =>
        performance
          .getEntriesByType("resource")
          .some((e) => e.name.includes("stage-lineups") && "responseEnd" in e && e.responseEnd),
      null,
      { timeout: PLAYWRIGHT_TIMEOUTS.navigation },
    );
  await target.click();
}

/**
 * How a card names a champion the CORPUS cannot name.
 *
 * 50 of the game's own stage types carry no name — a boss's adds are baked
 * with the untranslated key text, which `dump-heroes.mjs` nulls at the source.
 * The card falls back to a catalog string, the same one the favorite list
 * uses, so one champion cannot read two ways on one screen.
 *
 * The mocked corpus names nobody, so in specs EVERY stage champion reads this
 * way — which is why the spelling lives here rather than in eighteen places
 * that would drift apart the next time the wording changes.
 */
export function unnamedChampion(typeId: number | string): string {
  return `Champion ${typeId}`;
}

/** The same, as the pattern that pulls a type id back OUT of a card's text. */
export const UNNAMED_CHAMPION_RE = /Champion (\d+)/;

/**
 * Open the stage picker FROM THE ENEMY CARD.
 *
 * The Optimizer's card offers no kinds (for the
 * optimizer every kind but a picked stage is the same thing) — the stage is
 * ONE chip beside the numbers enemies, "Pick a place…" until one is picked
 * and the place's name after. Pressing it opens the picker, through the
 * starred-fights menu when anything is starred. The dialog it returns is
 * the one every spec then drives with `pickRegion`. Its apply takes the
 * WHOLE STAGE unless a card was clicked.
 */
export async function openEnemyPicker(page: Page): Promise<Locator> {
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
  await card.getByTestId("enemy-stage").click();
  const viaMenu = page.getByRole("menuitem", { name: "Pick a place…" });
  if (await viaMenu.isVisible().catch(() => false)) await viaMenu.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

/**
 * One row of the picker's champion table, by what it shows — a champion's
 * name, or "Highest on this stage". The row IS a button (it picks on click), so a
 * row reads `aria-pressed` like the cards it replaced.
 */
export function stageRow(dialog: Locator, text: string | RegExp): Locator {
  return dialog.getByRole("button").filter({ hasText: text }).first();
}

/**
 * One stat off a table row, by its column head ("HP", "C.RATE"). The cell
 * names its column (`data-stat`) because the row no longer repeats the
 * labels — they stand once, in the header. The first line is the value; the
 * second is the "need" under RES and ACC.
 */
export async function rowStat(row: Locator, label: string): Promise<string> {
  return (await row.locator(`[data-stat="${label}"] > :first-child`).innerText()).trim();
}

/** A whole-number stat off a row ("526,889" → 526889). */
export async function rowStatNumber(row: Locator, label: string): Promise<number> {
  return Number((await rowStat(row, label)).replace(/[^\d.]/g, ""));
}
