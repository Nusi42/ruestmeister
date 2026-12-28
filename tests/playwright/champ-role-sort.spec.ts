/**
 * A champion's ROLE (Attack, Defense, HP, Support) on the roster, and the
 * identity columns as SORTS.
 *
 * Pinned here, because each can be wrong quietly:
 *   1. the Role column names the role in the user's word ("HP", not the
 *      enum's "Health"), narrows from the filter panel, and sorts in the
 *      game's own role order rather than alphabetically;
 *   2. sorting by Aura reads clause by clause — the stat first, then the
 *      stronger clause first — and under an aura filter reads the LIT
 *      clauses alone, dimming the ones the filter did not ask for: a Lord
 *      filtered by SPD must sort by her SPD aura, not by the ATK one she
 *      happens to list first;
 *   3. the relic filter finds a wearer by the relic's own name;
 *   4. a Mythical's SECOND body has its own role: the role filter finds her
 *      through it and shows her in that body, her first body's role riding
 *      beside it dimmed.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const KAEL = 1001;
const ATHEL = 1022;
const ELHAIN = 1003;
/** relics.json id 1 — "Unholy Grail". */
const UNHOLY_GRAIL = 1;

type Aura = {
  stat: string;
  absolute: boolean;
  amount: number;
  area: string | null;
  element: string | null;
  faction: string | null;
};

const clause = (stat: string, amount: number, scope: Partial<Aura> = {}): Aura => ({
  stat,
  absolute: false,
  amount,
  area: null,
  element: null,
  faction: null,
  ...scope,
});

const STATS = { hp: 125, atk: 93, def: 82, spd: 107, res: 30, acc: 0, critRate: 15, critDmg: 50 };
/** A base sheet; `altRole` adds a second body of that role (a Mythical). */
const sheet = (aura: Aura[], altRole?: string) => ({
  ...STATS,
  boss: false,
  aura,
  ...(altRole ? { forms: [{ role: altRole, stats: STATS }] } : {}),
});

const championRow = (id: number, typeId: number, relic?: number) => ({
  id,
  typeId,
  level: 60,
  grade: 6,
  marker: 0,
  locked: false,
  inStorage: false,
  inReserve: false,
  artifacts: {},
  doubleAscend: { grade: 0, blessingId: 0 },
  masteries: [],
  ...(relic ? { relic: { typeId: relic, level: 3, rank: "Rank1", activated: true } } : {}),
});

const heroRow = (id: number, name: string, role: string) => ({
  id,
  name,
  shortName: name,
  affinity: "magic",
  faction: "DarkElves",
  rarity: "rare",
  role,
});

/** Three champions, one per role the sort has to order, filter panel closed.
 *  Kael's aura lists ATK first and SPD (Dungeons only) second; Athel's is a
 *  stronger SPD; Elhain has none. */
async function openRoster(page: Page, athelAltRole?: string) {
  await page.setViewportSize({ width: 1900, height: 1200 });
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...base,
        champions: {
          champions: [
            championRow(80, KAEL, UNHOLY_GRAIL),
            championRow(81, ATHEL),
            championRow(82, ELHAIN),
          ],
        },
      },
      hero_search: [
        heroRow(KAEL, "Kael", "Attack"),
        heroRow(ATHEL, "Athel", "Support"),
        heroRow(ELHAIN, "Elhain", "Defense"),
      ],
      hero_stats: {
        [KAEL]: sheet([clause("Attack", 0.33), clause("Speed", 0.19, { area: "Dungeon" })]),
        [ATHEL]: sheet([clause("Speed", 0.25)], athelAltRole),
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("3 champions")).toBeVisible();
  // The aura column drawing says every sheet has landed — the aura
  // dimensions only appear then, and a sort by aura is only stable then.
  await expect(page.getByRole("table").getByText("+33% ATK", { exact: true })).toBeVisible();
}

/** One row of the filter panel, addressed by its label. */
const panelRow = (page: Page, label: string) =>
  page.locator("div", { has: page.getByText(label, { exact: true }) }).last();

/** The champions in the order the table shows them (the header row skipped). */
async function order(page: Page): Promise<string[]> {
  const rows = page.getByRole("table").getByRole("row");
  const names: string[] = [];
  for (let i = 1; i < (await rows.count()); i++) {
    const text = await rows.nth(i).textContent();
    for (const name of ["Kael", "Athel", "Elhain"]) if (text?.includes(name)) names.push(name);
  }
  return names;
}

test("the Role column names the role, sorts in the game's order and narrows", async ({ page }) => {
  await openRoster(page);
  const table = page.getByRole("table");
  const headers = table.getByRole("columnheader");
  const roleCol = await headers.allTextContents().then((h) => h.findIndex((x) => x === "Role"));
  expect(roleCol).toBeGreaterThan(-1);
  // The role is its icon, its name the icon's own.
  const role = (name: string) =>
    table.getByRole("row").filter({ hasText: name }).getByRole("cell").nth(roleCol);
  await expect(role("Kael").getByRole("img")).toHaveAccessibleName("Attack");
  await expect(role("Athel").getByRole("img").first()).toHaveAccessibleName("Support");

  // Attack · Defense · HP · Support is the game's order, not the alphabet's —
  // and a KIND sorts from its top on the first click, unlike a number.
  await table.getByRole("button", { name: "Role", exact: true }).click();
  expect(await order(page)).toEqual(["Kael", "Elhain", "Athel"]);
  await table.getByRole("button", { name: "Role", exact: true }).click();
  expect(await order(page)).toEqual(["Athel", "Elhain", "Kael"]);

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await panelRow(page, "Role").getByRole("button", { name: "Support", exact: true }).click();
  await expect(page.getByText("1 of 3 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(table.getByRole("row").filter({ hasText: "Kael" })).toHaveCount(0);
});

test("sorting by aura reads clause by clause, and only the lit clauses under a filter", async ({
  page,
}) => {
  await openRoster(page);
  const table = page.getByRole("table");
  await table.getByRole("columnheader", { name: "Aura" }).getByRole("button").click();
  // ATK sorts before SPD, and no aura at all sorts last.
  expect(await order(page)).toEqual(["Kael", "Athel", "Elhain"]);

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await panelRow(page, "Aura stat").getByRole("button", { name: "SPD", exact: true }).click();
  await expect(page.getByText("2 of 3 champions")).toBeVisible();
  await page.keyboard.press("Escape");

  // Kael is in for her SECOND clause, so her first one dims — and the sort
  // now compares the two SPD auras: Athel's +25% before Kael's +19%.
  await expect(
    table
      .getByText("+33% ATK", { exact: true })
      .locator("xpath=ancestor-or-self::*[contains(@class,'MuiTypography-root')][1]")
      .first(),
  ).toHaveCSS("opacity", "0.45");
  expect(await order(page)).toEqual(["Athel", "Kael"]);
});

test("the relic filter finds the wearer by the relic's name", async ({ page }) => {
  await openRoster(page);
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Unholy Grail" }).first().click();
  await expect(page.getByText("1 of 3 champions")).toBeVisible();
});

test("a Mythical is found through her second body's role and shown in it", async ({ page }) => {
  // Athel: Support in her first body, Defense in her second.
  await openRoster(page, "Defense");
  const table = page.getByRole("table");
  const athel = table.getByRole("row").filter({ hasText: "Athel" });
  const headers = table.getByRole("columnheader");
  const roleCol = await headers.allTextContents().then((h) => h.findIndex((x) => x === "Role"));
  // At rest she is her first body, the other body's role beside it, quieter.
  const roles = athel.getByRole("cell").nth(roleCol).getByRole("img");
  await expect(roles.first()).toHaveAccessibleName("Support");
  await expect(roles.nth(1)).toHaveAccessibleName("Defense");

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await panelRow(page, "Role").getByRole("button", { name: "Defense", exact: true }).click();
  // Elhain by her only body, Athel by her second.
  await expect(page.getByText("2 of 3 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(roles.first()).toHaveAccessibleName("Defense");
  await expect(roles.nth(1)).toHaveAccessibleName("Support");
  await expect(athel).toContainText("Alt form");
});
