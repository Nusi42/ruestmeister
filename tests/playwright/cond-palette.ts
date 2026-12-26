// Driving the condition palette (`src/condPalette.tsx`): the "+" of a rail
// and the reading chip both open it; nothing changes until its press.
import type { Locator, Page } from "@playwright/test";

/** The open palette. */
export function palette(page: Page): Locator {
  return page.getByRole("group", { name: "Pick what to check" });
}

/** Presses `add` (a rail's "+") and adds the line the palette starts on. */
export async function addLine(page: Page, add: Locator): Promise<void> {
  await add.click();
  await palette(page).getByRole("button", { name: "Add", exact: true }).click();
}

/** Opens `chip` (a reading chip; default: the page's only one), finds
 *  `query` (default: `name`'s words), picks the reading `name` and applies it. */
export async function pickReading(
  page: Page,
  name: string | RegExp,
  query?: string,
  chip: Locator = page.getByRole("button", { name: "Metric" }),
): Promise<void> {
  await chip.click();
  const p = palette(page);
  // The palette opens on the line's own family: anything else is found.
  const find = query ?? (typeof name === "string" ? name : name.source.replace(/[\^$\\]/g, ""));
  await p.getByPlaceholder("Find: HP, poison, form…").fill(find);
  await p.getByRole("menu", { name: "What to check" }).getByRole("menuitem", { name }).click();
  await p.getByRole("button", { name: "Change", exact: true }).click();
}

/** Opens `chip` (a whom chip; default: the page's only one), picks the whom
 *  whose name starts with `name` and applies it. The line's reading stays. */
export async function pickWhom(
  page: Page,
  name: string,
  chip: Locator = page.getByRole("button", { name: /^Subject/ }),
): Promise<void> {
  await chip.click();
  const p = palette(page);
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await p
    .getByRole("menu", { name: "On whom" })
    .getByRole("menuitem", { name: new RegExp(`^${esc}(\\s|$)`) })
    .click();
  await p.getByRole("button", { name: "Change", exact: true }).click();
}
