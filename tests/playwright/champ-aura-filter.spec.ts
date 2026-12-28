/**
 * Filtering the roster by the aura a champion GIVES.
 *
 * The roster already SHOWED each champion's aura; picking a leader out of a
 * thousand champions still meant reading a thousand rows. Three questions are
 * now askable instead — which stat it lifts, where it counts, and whether it
 * is a Unity aura — and each of the three can be wrong in a way the column
 * cannot:
 *
 *   1. a champion the game gives TWO auras (Teox, Acelin — the UNITY AURA
 *      champions) must answer to BOTH of them. A predicate over "her aura"
 *      singular finds the first clause and silently hides her from every
 *      search the second one would have matched — the exact bug this filter
 *      exists to avoid, and the reason each dimension asks "does ANY clause
 *      match";
 *   2. the scope row carries TWO key spaces at once — `AreaTypeId`s and
 *      AFFINITIES — and must offer the game's own display names ("Dungeons")
 *      while matching on the corpus' keys ("Dungeon"), with an unscoped
 *      clause its own option rather than the absence of one;
 *   3. a Unity Aura is BOTH halves — two clauses, one of them scoped to her
 *      own faction — and either half alone gets it wrong. Measured over the
 *      corpus: 99 types (15 champions in their ascension variants) match,
 *      every one exactly two clauses with exactly one faction scope, and no
 *      two-clause type anywhere lacks that faction clause. Rhaia is the
 *      lookalike that settles it: ONE aura, +35% ATK to her own Sylvan
 *      Watchers — narrow, but not a Unity aura — and she is pinned below.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const KAEL = 1001;
const ATHEL = 1022;
const ELHAIN = 1003;
const GALEK = 1004;
/** The faction every fixture champion belongs to — a Unity Aura's second
 *  clause scopes to the leader's OWN faction, so the clause and the roster
 *  row have to name the same one or the fixture is not a Unity Aura at all. */
const FACTION = "DarkElves";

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

/** `hero_stats` answers one shape — the base sheet, with the aura on it. */
const sheet = (aura: Aura[]) => ({
  hp: 125,
  atk: 93,
  def: 82,
  spd: 107,
  res: 30,
  acc: 0,
  critRate: 15,
  critDmg: 50,
  boss: false,
  aura,
});

const championRow = (id: number, typeId: number) => ({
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
});

const heroRow = (id: number, name: string) => ({
  id,
  name,
  shortName: name,
  affinity: "magic",
  faction: FACTION,
  rarity: "rare",
});

/** Four champions on the roster, so a filter can leave some out. */
function dump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    champions: {
      champions: [
        championRow(80, KAEL),
        championRow(81, ATHEL),
        championRow(82, ELHAIN),
        championRow(83, GALEK),
      ],
    },
  };
}

const ROSTER = [
  heroRow(KAEL, "Kael"),
  heroRow(ATHEL, "Athel"),
  heroRow(ELHAIN, "Elhain"),
  heroRow(GALEK, "Galek"),
];

/**
 * The roster with these sheets, filter panel open.
 *
 * Kael leads with an unscoped ATK aura and Athel with a SPD one that only
 * counts in Dungeons. Elhain carries a UNITY AURA — HP for everyone plus
 * C.RATE for her own faction, the Teox/Acelin shape. Galek's aura is scoped
 * by AFFINITY instead, the other key space the scope row carries.
 */
async function openFilteredRoster(page: Page) {
  await page.setViewportSize({ width: 1900, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: dump(),
      hero_search: ROSTER,
      hero_stats: {
        [KAEL]: sheet([clause("Attack", 0.33)]),
        [ATHEL]: sheet([clause("Speed", 0.19, { area: "Dungeon" })]),
        [ELHAIN]: sheet([
          clause("Health", 0.3),
          clause("CriticalChance", 0.3, { faction: FACTION }),
        ]),
        [GALEK]: sheet([clause("Defence", 0.21, { element: "Force" })]),
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("4 champions")).toBeVisible();
  // The aura column drawing is what says the sheets have LANDED — the
  // dimensions hide themselves until every row's sheet is read, so opening
  // the panel before that would find no Aura section at all.
  await expect(page.getByRole("table").getByText("+33% ATK", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
}

/** One row of the Aura section, addressed by its label — never by a position
 *  among the panel's buttons: "SPD" is offered by this row and by nothing
 *  else here, but the roster's other sections grow, and an index would
 *  silently retarget when they do. */
const auraRow = (page: Page, label: string) =>
  page.locator("div", { has: page.getByText(label, { exact: true }) }).last();

test("the aura stat narrows the roster, and a Unity leader answers to BOTH of hers", async ({
  page,
}) => {
  await openFilteredRoster(page);

  // ATK is Kael's only. Elhain's aura lifts HP and C.RATE, so she is out.
  await auraRow(page, "Aura stat").getByRole("button", { name: "ATK", exact: true }).click();
  await expect(page.getByText("1 of 4 champions")).toBeVisible();

  // C.RATE is the UNITY leader's SECOND clause. Finding her through it is
  // the whole point: a filter that read only her first would show nothing.
  await auraRow(page, "Aura stat").getByRole("button", { name: "ATK", exact: true }).click();
  await auraRow(page, "Aura stat").getByRole("button", { name: "C.RATE", exact: true }).click();
  await expect(page.getByText("1 of 4 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Elhain")).toBeVisible();
  await expect(page.getByText("Kael")).toHaveCount(0);
});

test("the scope row carries areas and affinities alike, each named as the game names it", async ({
  page,
}) => {
  await openFilteredRoster(page);
  const row = auraRow(page, "Counts in");

  // The corpus stores "Dungeon"; the toggle says what the game says.
  await row.getByRole("button", { name: "Dungeons", exact: true }).click();
  await expect(page.getByText("1 of 4 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Athel")).toBeVisible();
  await expect(page.getByText("Elhain")).toHaveCount(0);

  // An AFFINITY scope shares the row — the second key space, and the reason
  // the values are prefixed rather than trusted to be distinct strings.
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await row.getByRole("button", { name: "Dungeons", exact: true }).click();
  await row.getByRole("button", { name: "Force", exact: true }).click();
  await expect(page.getByText("1 of 4 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Galek")).toBeVisible();
  await expect(page.getByText("Athel")).toHaveCount(0);

  // "Anywhere" is its own option, not the absence of one: it picks out the
  // unconditional clauses — Kael's ATK and the Unity leader's general HP,
  // but not Athel or Galek, whose only auras are bound to a scope.
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await row.getByRole("button", { name: "Force", exact: true }).click();
  await row.getByRole("button", { name: "Anywhere", exact: true }).click();
  await expect(page.getByText("2 of 4 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Athel")).toHaveCount(0);
  await expect(page.getByText("Galek")).toHaveCount(0);
});

test("the Unity toggle finds the leaders who give their own faction a second aura", async ({
  page,
}) => {
  await openFilteredRoster(page);
  const row = auraRow(page, "Unity aura");

  await row.getByRole("button", { name: "Unity aura", exact: true }).click();
  await expect(page.getByText("1 of 4 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Elhain")).toBeVisible();
  await expect(page.getByText("Kael")).toHaveCount(0);
  await expect(page.getByText("Athel")).toHaveCount(0);

  // "Plain" is the other half of an aura she HAS — the three ordinary
  // leaders, and never a champion who leads with nothing at all (those
  // answer on the stat row's own "No aura" option instead).
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await row.getByRole("button", { name: "Unity aura", exact: true }).click();
  await row.getByRole("button", { name: "Plain", exact: true }).click();
  await expect(page.getByText("3 of 4 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Elhain")).toHaveCount(0);
});

test("a lone faction-scoped aura is NOT a Unity aura", async ({ page }) => {
  // Rhaia's shape: ONE aura, +35% ATK to her own Sylvan Watchers. Narrow,
  // but it is not a second aura layered on a general one — the game does not
  // call her a Unity leader, and neither may the filter. Asking only whether
  // a faction clause exists called her one; asking only for two clauses gets
  // it wrong the other way. The test is both halves together.
  await page.setViewportSize({ width: 1900, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: dump(),
      hero_search: ROSTER,
      hero_stats: {
        [KAEL]: sheet([clause("Attack", 0.33)]),
        [ATHEL]: sheet([clause("Speed", 0.19, { area: "Dungeon" })]),
        // The real thing: a general clause plus an own-faction one.
        [ELHAIN]: sheet([
          clause("Health", 0.3),
          clause("CriticalChance", 0.3, { faction: FACTION }),
        ]),
        // The lookalike: one clause, faction-scoped.
        [GALEK]: sheet([clause("Defence", 0.21, { faction: FACTION })]),
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("table").getByText("+33% ATK", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Filter", exact: true }).click();

  await auraRow(page, "Unity aura")
    .getByRole("button", { name: "Unity aura", exact: true })
    .click();
  await expect(page.getByText("1 of 4 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  // Elhain alone — Galek's single narrow aura leaves her on the plain side.
  await expect(page.getByText("Elhain")).toBeVisible();
  await expect(page.getByText("Galek")).toHaveCount(0);
});

test("champions who lead with nothing are their own answer", async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: dump(),
      hero_search: ROSTER,
      // The other three are in the answer with an EMPTY aura list — read,
      // and there is nothing. A type merely absent would read as "not
      // fetched yet" and hide the whole section.
      hero_stats: {
        [KAEL]: sheet([clause("Attack", 0.33)]),
        [ATHEL]: sheet([]),
        [ELHAIN]: sheet([]),
        [GALEK]: sheet([]),
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("table").getByText("+33% ATK", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Filter", exact: true }).click();

  await auraRow(page, "Aura stat").getByRole("button", { name: "No aura", exact: true }).click();
  await expect(page.getByText("3 of 4 champions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Kael")).toHaveCount(0);
});
