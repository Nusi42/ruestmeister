/**
 * Enemy card helpers — the card itself, and its fields BY NAME.
 *
 * The specs used to reach for `getByRole("spinbutton").nth(7)`, which encodes
 * the card's row ORDER into every assertion: reordering the stats into the
 * app's own HP/ATK/DEF/SPD/RES/ACC then failed six
 * tests that had nothing to say about order, each reporting a neighbouring
 * stat's number as a wrong value. Addressing a field by the label beside it
 * says what the test means and survives the next reorder.
 *
 * `FieldRow` lays the label and its control out as a GRID rather than a
 * `<label for>` pair, so there is no accessible-name link to query — the row
 * is found by its text, then the input inside it.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { fieldRow } from "./fieldRow";

/** The Enemy card — the one carrying the target-kind row. */
export function enemyCard(page: Page): Locator {
  return page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
}

/**
 * One numeric field of the Enemy card, by the label beside it.
 *
 * EXACT text, and the row is matched on its own direct label cell: "DEF" and
 * "DEF destroyed" are two rows of this card, and a substring match would make
 * the first ambiguous and the pair interchangeable.
 */
export function enemyField(page: Page, label: string): Locator {
  return fieldRow(enemyCard(page), label).getByRole("spinbutton").first();
}

/**
 * The Stats tab's ENEMY column cell for one stat — the enemy's own value, so
 * the Min/Max fields and the bracketed "what you need" cannot be mistaken for
 * it. The column's header NAMES the target (it changes with every pick), so
 * it is found by its place: just left of the Arena column. It was the row's
 * last cell until the Arena column joined; a position from the
 * end silently read Arena's "—" instead. Counted in the Arena header's own
 * row: the Damage block above it has a header row of its own.
 */
export async function statsEnemyCell(page: Page, stat: string): Promise<Locator> {
  const arenaHead = page.getByRole("columnheader").filter({ hasText: /^Arena/ });
  await expect(arenaHead).toBeVisible();
  const heads = page.getByRole("row").filter({ has: arenaHead }).getByRole("columnheader");
  const arena = (await heads.allInnerTexts()).findIndex((h) => /^Arena/.test(h));
  return page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: stat, exact: true }) })
    .getByRole("cell")
    .nth(arena - 1);
}

/** Type a value into one of those fields and commit it. */
export async function setEnemyField(page: Page, label: string, value: string) {
  const field = enemyField(page, label);
  await field.fill(value);
  await field.blur();
  await expect(field).toHaveValue(value);
}

/**
 * Settings → Enemies: the merged table where each COLUMN is a fight —
 * the pinned "Defaults" first, then every named enemy.
 *
 * The two used to be separate cards, so the specs found the defaults by a card
 * title and read them as label/control rows. They are a column now, and a
 * column is found by the header it sits under.
 */
export function enemiesCard(page: Page): Locator {
  return page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemies", { exact: true }) })
    .first();
}

/**
 * One column of that table, as {row label → value}.
 *
 * Read from the DOM in one pass rather than cell by cell: the row labels live
 * in the first cell of each row and the column's own index is settled once by
 * the header, so a spec asks for "the Defaults column" and never for "the
 * second cell along".
 */
export async function enemyColumn(page: Page, header: string): Promise<Record<string, string>> {
  await expect(enemiesCard(page)).toBeVisible();
  const pairs = await enemiesCard(page).evaluate((el, want) => {
    const table = el.querySelector("table");
    if (!table) return [];
    const head = [...(table.querySelectorAll("thead th") ?? [])];
    // A column's header is either a label (Defaults) or a text field (a named
    // enemy), so both shapes are asked for.
    const at = head.findIndex((th) => {
      const input = th.querySelector("input") as HTMLInputElement | null;
      return (input ? input.value : (th as HTMLElement).innerText).trim() === want;
    });
    if (at < 0) return [];
    return [...table.querySelectorAll("tbody tr")].flatMap((tr) => {
      const cells = [...tr.children];
      const label = (cells[0] as HTMLElement | undefined)?.innerText.trim() ?? "";
      const cell = cells[at] as HTMLElement | undefined;
      if (label === "" || cell == null) return [];
      const input = cell.querySelector("input") as HTMLInputElement | null;
      const select = cell.querySelector(".MuiSelect-select") as HTMLElement | null;
      // A switch reports checked/unchecked; a number or a select its value.
      const value =
        input?.type === "checkbox"
          ? String(input.checked)
          : select
            ? select.innerText.trim()
            : (input?.value ?? "");
      return [[label, value] as [string, string]];
    });
  }, header);
  return Object.fromEntries(pairs);
}

/**
 * One editable cell of that table, by its column header and row label.
 *
 * The column index is resolved from the DOM, never assumed: it is whatever the
 * enemy list makes it, and the pinned Defaults column shifts every other one.
 */
export async function enemyCell(page: Page, header: string, row: string): Promise<Locator> {
  const at = await enemiesCard(page).evaluate((el, want) => {
    const head = [...(el.querySelectorAll("thead th") ?? [])];
    return head.findIndex((th) => {
      const input = th.querySelector("input") as HTMLInputElement | null;
      return (input ? input.value : (th as HTMLElement).innerText).trim() === want;
    });
  }, header);
  expect(at, `no column headed "${header}"`).toBeGreaterThan(-1);
  return enemiesCard(page)
    .locator("tbody tr")
    .filter({ has: page.getByText(row, { exact: true }) })
    .first()
    .locator("td, th")
    .nth(at)
    .locator("input, .MuiSelect-select")
    .first();
}
