/**
 * A champion's OWN aura — what she gives the team she leads.
 *
 * The corpus has carried this all along (`HeroBaseStats.aura`, served by
 * `hero_stats`), but nothing showed it: the only aura on screen was the one
 * you typed into the optimizer by hand, and the only one resolved was the
 * ENEMY leader's. So "who should lead this run" was a question the app held
 * the answer to and never stated.
 *
 * Three things are pinned here, because the aura can be wrong three ways:
 *   1. the roster column and the hover plate not showing it at all, or
 *      showing it without its SCOPE — "+33% ATK" and "+33% ATK in the Arena"
 *      are different facts, and a leader picked on the first is picked wrong;
 *   2. the leader fill writing the wrong NUMBER — a percent clause is a
 *      fraction of a base, but on the crit axes it is an absolute addition
 *      (`addsDirectly`), and the fill must put back exactly the fraction the
 *      corpus stated rather than the points the fold turned it into;
 *   3. the fill ignoring scope — an aura for Magic allies must not fill lines
 *      for the Force champion being built, and saying so beats silently
 *      leaving the row unchanged.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The default store's two roster champions. Kael is Dark Elves / magic,
 *  Athel Banner Lords / force — so one scope matches and the other does not,
 *  which is the whole of test 3. */
const KAEL = 1001;
const ATHEL = 1022;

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

/** A base sheet is required beside the aura — `hero_stats` answers one shape,
 *  and a row without the stats is not a row the corpus would ever send. */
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

async function openRoster(page: Page, heroStats: Record<string, unknown>) {
  await page.setViewportSize({ width: 1900, height: 1200 });
  await mockTauri(page, { overrides: { hero_stats: heroStats } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
}

test("the roster names each champion's aura, with the scope that narrows it", async ({ page }) => {
  await openRoster(page, {
    // Unscoped: it reaches everyone, so nothing is bracketed after it.
    [KAEL]: sheet([clause("Attack", 0.33)]),
    // Scoped to a place: the strength alone would over-promise.
    [ATHEL]: sheet([clause("Speed", 0.19, { area: "Dungeon" })]),
  });
  const table = page.getByRole("table");
  await expect(table.getByText("+33% ATK", { exact: true })).toBeVisible();
  // The scope rides WITH the strength, in one cell — a reader must never have
  // to look somewhere else to learn that a number is conditional.
  // The game's own DISPLAY name for the area ("Dungeons"), not the AreaTypeId
  // key it is stored under ("Dungeon") — a scope the user reads, not one the
  // corpus writes.
  await expect(table.getByText("+19% SPD (Dungeons)")).toBeVisible();
});

test("a champion with no aura reads as none, not as a blank the eye skips", async ({ page }) => {
  // Kael has one, Athel is absent from the corpus answer entirely — the
  // "read, and there is nothing" state, which must look different from the
  // "not read yet" one.
  await openRoster(page, { [KAEL]: sheet([clause("Attack", 0.33)]) });
  const table = page.getByRole("table");
  await expect(table.getByText("+33% ATK", { exact: true })).toBeVisible();
  // Athel's aura cell draws the same dash every other empty cell in this
  // table uses. Found by COLUMN INDEX against the header, so the assertion
  // survives a column being added anywhere else in the row (several other
  // cells legitimately hold a dash too).
  const headers = table.getByRole("columnheader");
  const auraCol = await headers.allTextContents().then((h) => h.findIndex((x) => x === "Aura"));
  expect(auraCol).toBeGreaterThan(-1);
  const athelRow = table.getByRole("row").filter({ hasText: "Athel" });
  await expect(athelRow.getByRole("cell").nth(auraCol)).toHaveText("—");
});

test("several clauses are all stated — an aura is not one line by nature", async ({ page }) => {
  await openRoster(page, {
    [KAEL]: sheet([clause("Attack", 0.33), clause("CriticalChance", 0.3, { area: "Arena" })]),
  });
  const table = page.getByRole("table");
  await expect(table.getByText("+33% ATK", { exact: true })).toBeVisible();
  await expect(table.getByText("+30% C.RATE (Arena)")).toBeVisible();
});

test("the hover plate spells her aura out too — one champion, one answer", async ({ page }) => {
  // The plate and the column read the SAME champion, so they must not be able
  // to disagree: both go through `auraClausesOf`, and this is what pins that
  // the plate actually shows it rather than quietly dropping the row.
  await openRoster(page, { [KAEL]: sheet([clause("Health", 0.25, { faction: "BannerLords" })]) });
  await page.getByText("Kael", { exact: false }).first().hover();
  // The faction scope is the GAME's display name ("Banner Lords"), through
  // the same `factionLabel` door the plate's own faction line uses.
  // Read IN the plate: the roster's Aura column shows the same words, so an
  // unscoped read passed on the column before the plate opened and failed
  // strict mode once both were up.
  await expect(page.getByRole("tooltip").getByText("+25% HP (Banner Lords)")).toBeVisible();
});

/** The Aura row's chip for one stat — the filled line as the user sees it.
 *  Found through its REMOVE control's accessible name ("the ATK aura"), the
 *  one string on the row that names a stat and cannot be anything else: the
 *  picker popover behind the row lists every axis by name, so matching text
 *  inside the card is ambiguous by construction. */
function auraChip(card: ReturnType<Page["locator"]>, stat: string) {
  return card
    .locator("div")
    .filter({ has: card.page().getByRole("button", { name: `the ${stat} aura` }) })
    .last();
}

/** Dismisses the axis popover the fill was started from. It stays open over
 *  the card (it is where the strengths are edited), so the row's own chips —
 *  what the rest of the app sees — are only readable once it is gone. */
async function closePicker(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "From a leader" })).toBeHidden();
}

/** Opens the Aura row's picker on the Scenario tab, where the leader fill
 *  lives. The champion being built is Kael (the store's first). */
async function openAuraPicker(page: Page, heroStats: Record<string, unknown>) {
  await page.setViewportSize({ width: 1900, height: 1200 });
  await mockTauri(page, { overrides: { hero_stats: heroStats } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Aura & area", { exact: true }) })
    .first();
  await card.getByRole("button", { name: "Add" }).first().click();
  return card;
}

test("the fill writes the leader's own lines instead of them being typed", async ({ page }) => {
  const card = await openAuraPicker(page, {
    // Athel leads with an unscoped ATK aura; Kael receives it.
    [ATHEL]: sheet([clause("Attack", 0.33)]),
    [KAEL]: sheet([]),
  });
  await page.getByRole("button", { name: "From a leader" }).click();
  // The picker IS the roster table — the same surface every other champion
  // choice is made on, now carrying the aura column the choice is made on.
  // A double-click commits the pick — the roster table's own rule, the same
  // one every other champion choice in the app is made with.
  await page.getByRole("dialog").getByText("Athel").first().dblclick();
  await expect(page.getByText("Filled from Athel.")).toBeVisible();
  // The line lands as a real chip on the row, indistinguishable from one that
  // was typed: the fill changes where the value COMES FROM, not the model.
  // Read off the CHIP, not the card — the picker popover behind it lists
  // every axis by name, so the card as a whole holds "ATK" either way.
  await closePicker(page);
  await expect(auraChip(card, "ATK")).toContainText("+33%");
});

test("a crit-axis aura fills the fraction it stated, not the points it folds to", async ({
  page,
}) => {
  // The one clause that goes a different way through the fold: on the crit
  // axes a percent aura is an ABSOLUTE addition to the crit fraction, so
  // `stageAuraShifts` returns it in the flat map as percentage POINTS (30, not
  // 0.30). An `AuraLine` stores the fraction, so the fill has to send it back
  // the way it came — writing 30 there would read as +3000% on a row whose
  // every other value is a share of a base.
  const card = await openAuraPicker(page, {
    [ATHEL]: sheet([clause("CriticalChance", 0.3)]),
    [KAEL]: sheet([]),
  });
  await page.getByRole("button", { name: "From a leader" }).click();
  await page.getByRole("dialog").getByText("Athel").first().dblclick();
  await expect(page.getByText("Filled from Athel.")).toBeVisible();
  await closePicker(page);
  await expect(auraChip(card, "C.RATE")).toContainText("+30%");
});

test("a scope that does not reach this champion fills nothing, and says so", async ({ page }) => {
  await openAuraPicker(page, {
    // Athel's aura is for FORCE allies. Kael is magic, so it never reaches
    // her — an answer, not a failure, and the row must not silently sit still.
    [ATHEL]: sheet([clause("Attack", 0.33, { element: "force" })]),
    [KAEL]: sheet([]),
  });
  await page.getByRole("button", { name: "From a leader" }).click();
  // A double-click commits the pick — the roster table's own rule, the same
  // one every other champion choice in the app is made with.
  await page.getByRole("dialog").getByText("Athel").first().dblclick();
  await expect(page.getByText("Athel's aura doesn't reach this champion.")).toBeVisible();
});

test("a leader with no aura at all is named as such", async ({ page }) => {
  await openAuraPicker(page, { [ATHEL]: sheet([]), [KAEL]: sheet([]) });
  await page.getByRole("button", { name: "From a leader" }).click();
  // A double-click commits the pick — the roster table's own rule, the same
  // one every other champion choice in the app is made with.
  await page.getByRole("dialog").getByText("Athel").first().dblclick();
  await expect(page.getByText("Athel has no aura.")).toBeVisible();
});

test("the team's own leader fills the aura in one press, with no picker", async ({ page }) => {
  // Who leads is settled on the Teams page (the first
  // of the team's order), so the aura popout offers HER aura by name — on
  // the team's shared card too, where the roster fill is not offered.
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.teams = {
    order: ["t1"],
    groups: [],
    teams: {
      t1: {
        name: "CB team",
        color: "#4dd0c0",
        entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
        // Athel (61) stands first: she leads.
        order: [61, 60],
        plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
      },
    },
  };
  await page.setViewportSize({ width: 1900, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: dump,
      hero_stats: { [ATHEL]: sheet([clause("Attack", 0.33)]), [KAEL]: sheet([]) },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("button", { name: "Optimize", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Team" })).toHaveAttribute("aria-selected", "true");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Aura & area", { exact: true }) })
    .first();
  await card.getByRole("button", { name: "Add" }).first().click();
  await page.getByRole("button", { name: "From Athel, the leader" }).click();
  await expect(page.getByText("Filled from Athel.")).toBeVisible();
  // No picker opened: the one panel open is the aura editor itself.
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("dialog", { name: "Aura", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(auraChip(card, "ATK")).toContainText("+33%");
});

test("an empty aura field shows its whole None, not a cut word", async ({ page }) => {
  await openAuraPicker(page, { [ATHEL]: sheet([]), [KAEL]: sheet([]) });
  const panel = page.getByRole("dialog", { name: "Aura", exact: true });
  const fields = panel.getByPlaceholder("None");
  await expect(fields.first()).toBeVisible();
  // The placeholder's own width in the field's font against the room the
  // field gives it: a cut word reads as a typo ("Non").
  const cut = await fields.evaluateAll((inputs) =>
    inputs.flatMap((el) => {
      const input = el as HTMLInputElement;
      const style = getComputedStyle(input);
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room =
        input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return ctx.measureText(input.placeholder).width > room ? [input.placeholder] : [];
    }),
  );
  expect(cut).toEqual([]);
});

test("a card title's ⓘ sits on the middle of its capitals", async ({ page }) => {
  const card = await openAuraPicker(page, { [ATHEL]: sheet([]), [KAEL]: sheet([]) });
  await page.keyboard.press("Escape");
  // How far the ⓘ's middle sits below the middle of the capitals it follows:
  // a title is all capitals, so "middle of the line" is lower than its letters.
  const offsets = await card.locator("[data-testid=info-tip]").evaluateAll((icons) =>
    icons.slice(0, 1).map((icon) => {
      const text = icon.parentElement!;
      const probe = document.createElement("span");
      probe.style.display = "inline-block";
      probe.style.verticalAlign = "baseline";
      text.insertBefore(probe, icon);
      const baseline = probe.getBoundingClientRect().bottom;
      probe.remove();
      const style = getComputedStyle(text);
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const cap = ctx.measureText("H").actualBoundingBoxAscent;
      const box = icon.getBoundingClientRect();
      return box.top + box.height / 2 - (baseline - cap / 2);
    }),
  );
  // The title's: within half a pixel.
  expect(Math.abs(offsets[0])).toBeLessThanOrEqual(0.5);
});
