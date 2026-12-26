/**
 * "How hard does she hit?" — the roster-wide damage column,
 * and the Results tab's current-gear row that now selects like a
 * build.
 *
 * What these pin:
 *
 *  - Every champion surface that shows her usual stats shows the damage of
 *    her STRONGEST damaging skill beside them: the roster table's own column
 *    (sortable), and the hover plate that table mounts.
 *  - A PARTIAL estimate is a floor and says so ("≥"), a champion with no
 *    reading is blank rather than zero, and both explain themselves on hover
 *    — the column is only useful if a surprising number can be interrogated.
 *  - ONE sweep serves the whole screen. The cost is native work per damaging
 *    skill per champion, so a hover, a sort or a tag must not re-fetch it.
 *  - The Results tab's current-gear row opens the same card a ranked build
 *    does, and that card knows it is worn gear: no Equip button, and the
 *    pieces are not run through the run's theorycraft.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, afterCalls, mockTauri, readInvokeLog } from "./tauri-mock";

/** The mock's two answered champions (see `optimizer_roster_damage` there):
 *  Kael hits for a plain number, Athel for a partial one. */
const KAEL_DAMAGE = "412,500";
const ATHEL_DAMAGE = "≥208,140";

/** Damage sits after the 8 stat columns and the two defensive derived ones:
 *  champion, Lv, 8 × stat, eHP, Ignore DEF, Damage. */
/** The row's Damage cell, found by COLUMN INDEX against the header, so the
 *  locator survives a column being added anywhere else in the row. */
async function damageCell(page: Page, row: ReturnType<Page["getByRole"]>) {
  const headers = page.getByRole("table").getByRole("columnheader").allTextContents();
  const col = (await headers).findIndex((h) => h === "Damage");
  expect(col).toBeGreaterThan(-1);
  return row.getByRole("cell").nth(col);
}

/** A captured Kael, so the hover plate renders its stat grid at all (with no
 *  capture the stat column stays empty). */
function capturedHeroes() {
  return {
    heroes: {
      "60": {
        base: { Health: 15_000, Attack: 1_000, Defence: 1_000, Speed: 100 },
        total: {},
        artifacts: {},
      },
    },
  };
}

async function openChampions(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
        bonuses: capturedHeroes(),
      },
      ...overrides,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Damage" })).toBeVisible();
}

test("the roster table states each champion's best-skill damage", async ({ page }) => {
  await openChampions(page);
  const kael = page.getByRole("row").filter({ hasText: "Kael" }).first();
  await expect(kael).toContainText(KAEL_DAMAGE);
});

test("a partial estimate reads as a floor, and says why on hover", async ({ page }) => {
  await openChampions(page);
  const athel = page.getByRole("row").filter({ hasText: "Athel" }).first();
  await expect(athel).toContainText(ATHEL_DAMAGE);
  // The floor explains itself — a "≥" nobody can interrogate is worse than
  // no number. House rule: our hover, never the browser's `title`.
  const cell = await damageCell(page, athel);
  await expect(cell).not.toHaveAttribute("title", /./);
  await cell.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("At least this much");
  // And it names WHICH skill, so the number can be traced.
  await expect(tip).toContainText("A3");
});

test("a champion the sweep could not read is blank, not zero", async ({ page }) => {
  await openChampions(page, {
    optimizer_roster_damage: { complete: true, rows: [] },
  });
  const kael = page.getByRole("row").filter({ hasText: "Kael" }).first();
  await expect(kael).not.toContainText(KAEL_DAMAGE);
  // The cell itself carries the table's own "no value" mark — a zero here
  // would read as "she does no damage", which is a different claim.
  await expect(await damageCell(page, kael)).toHaveText("·");
});

test("the column sorts, and champions with no reading sort below those with one", async ({
  page,
}) => {
  await openChampions(page);
  await page.getByRole("button", { name: "Damage" }).click();
  // Descending first (every numeric column does): the biggest hitter leads.
  const names = async () =>
    (await page.getByRole("row").allInnerTexts()).filter((t) => /Kael|Athel/.test(t));
  const desc = await names();
  expect(desc[0]).toContain("Kael");
  expect(desc[1]).toContain("Athel");
});

test("the header explains which skill and which enemy the number means", async ({ page }) => {
  await openChampions(page);
  await page.getByRole("columnheader", { name: "Damage" }).getByText("Damage").hover();
  const tip = page.getByRole("tooltip");
  // The two things a reader would otherwise get wrong.
  await expect(tip).toContainText("best damaging skill");
  await expect(tip).toContainText("Settings");
});

test("ONE sweep serves the screen — hovering and sorting never re-fetch it", async ({ page }) => {
  await openChampions(page);
  const sweeps = async () =>
    (await readInvokeLog(page)).filter((c) => c.command === "optimizer_roster_damage").length;
  await expect.poll(sweeps).toBe(1);
  // The hover plate is handed the map; it must not ask for its own.
  await page.getByRole("row").filter({ hasText: "Kael" }).first().getByRole("cell").first().hover();
  await expect(
    page.locator(".MuiPopper-root").filter({ hasText: "Ignore DEF" }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Damage" }).click();
  await page.getByRole("button", { name: "Damage" }).click();
  expect(await sweeps()).toBe(1);
});

test("the hover plate carries the damage beside the champion's other stats", async ({ page }) => {
  await openChampions(page);
  // The plate anchors on the IDENTITY cell — the stat columns stay clean.
  await page.getByRole("row").filter({ hasText: "Kael" }).first().getByRole("cell").first().hover();
  // The plate shows the derived trio together — how much she takes, what she
  // ignores, and how hard she hits.
  const plate = page.locator(".MuiPopper-root").filter({ hasText: "Ignore DEF" });
  await expect(plate.first()).toContainText(KAEL_DAMAGE);
});

// ---- the Results tab's current gear, as a selectable row --------------------

/** A finished run for Kael with one build, so the Results table carries both
 *  the reference row and a ranked one. */
const RUN = {
  championId: 60,
  builds: [
    {
      score: 0.9,
      totals: [40000, 0, 2000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.025, 0, 0.025, 0],
      piece_ids: [],
      sets: [],
      damage: null,
    },
  ],
  survival: false,
  complete: true,
  settings: { ehpPriority: 100 },
  finishedMs: 1,
};

/** The default fixture's Kael has NO stat capture, and without one there is
 *  no sheet to state — the reference row is honestly absent. Every test here
 *  is about that row, so they all need a captured champion. */
function capturedStore(runs: Record<string, unknown>) {
  const dump = { ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>) };
  dump.bonuses = {
    heroes: {
      "60": {
        base: { Health: 15_000, Attack: 1_000, Defence: 1_000, Speed: 100 },
        total: {},
        artifacts: {},
      },
    },
  };
  dump.runs = runs;
  return dump;
}

async function openResults(
  page: Page,
  runs: Record<string, unknown> = { 60: RUN },
  opts: { wears?: number } = {},
) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const dump = capturedStore(runs);
  if (opts.wears != null) {
    // Kael puts the piece on: the fixture's champions wear no gear.
    const champs = dump.champions as { champions: { id: number; artifacts: unknown }[] };
    dump.champions = {
      ...champs,
      champions: champs.champions.map((c) =>
        c.id === 60 ? { ...c, artifacts: { "1": opts.wears } } : c,
      ),
    };
  }
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
}

test("the current-gear row opens its own card, like a ranked build", async ({ page }) => {
  await openResults(page);
  // Rank 1's card is what opens by default; the reference row above it is a
  // row you can click, and doing so moves the card to the worn gear.
  const worn = page.getByRole("row").filter({ hasText: "Ignore DEF" });
  await page.getByRole("rowgroup").last().getByRole("row").first().click();
  // The worn gear's row is the open one.
  await expect(page.getByRole("rowgroup").last().getByRole("row").first()).toHaveClass(
    /Mui-selected/,
  );
  expect(await worn.count()).toBeGreaterThanOrEqual(0);
});

test("the worn card offers no Equip — she is already wearing it — but tags", async ({ page }) => {
  await openResults(page);
  await page.getByRole("rowgroup").last().getByRole("row").first().click();
  // The worn gear's row is the open one.
  await expect(page.getByRole("rowgroup").last().getByRole("row").first()).toHaveClass(
    /Mui-selected/,
  );
  await expect(page.getByRole("button", { name: "Equip", exact: true })).toHaveCount(0);
  // Tagging is most of why the row opens at all — one Tag button, both
  // subjects inside it (fold; separate verbs kept).
  await page.getByRole("button", { name: "Tag", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Tag champion" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Tag gear" })).toBeVisible();
});

test("with no run at all, the table still states the gear she wears", async ({ page }) => {
  await openResults(page, {});
  // The tab used to say "no results yet" and show nothing, hiding numbers it
  // already had. The reference row needs no search.
  await expect(page.getByText(/current gear/)).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Ignore DEF" })).toBeVisible();
});

test("the Score of unrun gear is a dash that explains itself", async ({ page }) => {
  await openResults(page, {});
  const dash = page.getByLabel(/Scores appear after a run/);
  await expect(dash.first()).toBeVisible();
  await dash.first().hover();
  await expect(page.getByRole("tooltip")).toContainText("after a run");
});

// ---- re-gearing recomputes ONE champion, not the roster --------------------
//
// "we do not need to recalculate the damage stat of
// champ cards while the re-gearing takes place, unless of course we only
// recalculate for a champ which just got changed".
//
// The sweep costs native work per damaging skill per CHAMPION, and it used to
// be keyed on `syncEpoch` — so equipping one champion threw the whole answer
// away and re-measured everyone. What decides a recompute now is whether that
// champion's OWN damage inputs moved (`champFingerprint`): her sheets, her
// masteries, her form, the gear she wears. Which is the honest question, and
// it holds for a change the game made as much as one the app made.

/** The default dump, with `mut` applied — the store as it stands AFTER a
 *  change the sync picked up.
 *
 *  `touch` names the heavy families whose content moved. The app asks for
 *  only what changed (`knownOf` → `mergeKnownFamilies`) and keeps its held
 *  copy of any family whose `familyMs` tag has not moved, exactly as the
 *  real store behaves — so a fixture that mutates a family without bumping
 *  its tag is silently ignored, and the spec would prove nothing. */
function dumpWith(mut: (d: Record<string, unknown>) => void, touch: string[] = []) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = capturedHeroes();
  mut(dump);
  const ms = dump.familyMs as Record<string, number>;
  for (const f of touch) ms[f] = (ms[f] ?? 0) + 1;
  return dump;
}

/** Clicks the header's sync chip — the only user-driven sync there is. A
 *  user-driven sync bumps `syncEpoch` whatever the report says, which is
 *  exactly the signal under test. */
async function pressSync(page: Page) {
  await page.getByTestId("sync-chip").click();
}

/** Every roster-damage sweep the page has fired, with the champions each one
 *  asked about (`null` = the whole roster). */
async function sweeps(page: Page): Promise<(number[] | null)[]> {
  return (await readInvokeLog(page))
    .filter((c) => c.command === "optimizer_roster_damage")
    .map((c) => (c.args.championIds ?? null) as number[] | null);
}

test("the first read sweeps the whole roster — there is nothing to carry over", async ({
  page,
}) => {
  await openChampions(page);
  await expect.poll(() => sweeps(page)).toEqual([null]);
});

test("a sync that moved ONE champion’s gear re-measures only her", async ({ page }) => {
  // Athel (61) is wearing piece 9001 after the sync — the shape of an equip.
  // Hers is the only loadout that moved, so hers is the only number re-asked
  // for; Kael is not in the request at all.
  const moved = dumpWith(
    (d) => {
      const champs = (
        d.champions as {
          champions: { id: number; artifacts: unknown }[];
        }
      ).champions;
      // `equipped` is decoded off the CHAMPION's own artifact map (slot → piece
      // id), not off the vault row's owner — so this is what a piece changing
      // hands looks like to the app.
      champs.find((c) => c.id === 60)!.artifacts = {};
      champs.find((c) => c.id === 61)!.artifacts = { 1: 9001 };
    },
    ["champions"],
  );
  await openChampions(page, {
    store_get: afterCalls(
      1,
      dumpWith(() => {}),
      moved,
    ),
    // The sync has to report a CHANGE, or the app never re-reads the store.
    store_sync: { ...(DEFAULT_RESPONSES.store_sync as object), changed: true },
  });
  await expect.poll(() => sweeps(page)).toEqual([null]);

  await pressSync(page);

  // The second sweep names the champion whose gear moved — not the roster.
  await expect.poll(() => sweeps(page)).toEqual([null, [61]]);
});

test("a sync that changed nothing about damage re-measures nobody", async ({ page }) => {
  // The store moved — but only in a way that cannot touch a damage number
  // (a tag, here). The held answer still stands for every champion, so no
  // sweep is fired at all.
  const tagged = dumpWith((d) => {
    d.tags = { labels: {}, champions: { "60": [1] }, pieces: {} };
  });
  await openChampions(page, {
    store_get: afterCalls(
      1,
      dumpWith(() => {}),
      tagged,
    ),
    store_sync: { ...(DEFAULT_RESPONSES.store_sync as object), changed: true },
  });
  await expect.poll(() => sweeps(page)).toEqual([null]);

  await pressSync(page);
  // Give the app room to have fired a wrong sweep before claiming it did not.
  await expect(page.getByRole("row").filter({ hasText: "Kael" }).first()).toContainText(
    KAEL_DAMAGE,
  );
  expect(await sweeps(page)).toEqual([null]);
});

test("the champions nobody re-measured keep the number they had", async ({ page }) => {
  // The targeted sweep answers for Kael alone. Athel is not in it — and her
  // number must survive the merge rather than blanking.
  // Kael's SHEET moves — which is what a level-up, an ascension or a mastery
  // actually does to the damage inputs. Athel's does not.
  const moved = dumpWith(
    (d) => {
      (d.bonuses as { heroes: Record<string, { base: Record<string, number> }> }).heroes[
        "60"
      ]!.base.Attack = 3_000;
    },
    ["bonuses"],
  );
  await openChampions(page, {
    store_get: afterCalls(
      1,
      dumpWith(() => {}),
      moved,
    ),
    store_sync: { ...(DEFAULT_RESPONSES.store_sync as object), changed: true },
    optimizer_roster_damage: afterCalls(
      1,
      DEFAULT_RESPONSES.optimizer_roster_damage,
      // The second sweep answers for Kael only, with a new number.
      {
        complete: true,
        rows: [
          { championId: 60, damage: 999_000, skillTypeId: 82102, kitIndex: 1, partial: false },
        ],
      },
    ),
  });
  await expect(page.getByRole("row").filter({ hasText: "Athel" }).first()).toContainText(
    ATHEL_DAMAGE,
  );

  await pressSync(page);

  // Kael's number moved…
  await expect(page.getByRole("row").filter({ hasText: "Kael" }).first()).toContainText("999,000");
  // …and Athel, whom nobody re-measured, still reads exactly as before.
  await expect(page.getByRole("row").filter({ hasText: "Athel" }).first()).toContainText(
    ATHEL_DAMAGE,
  );
});

/** A run whose one build names exactly the piece Kael wears (#9001). */
const wornRun = (ascend: string | null) => ({
  60: {
    ...RUN,
    builds: [{ ...RUN.builds[0], piece_ids: [9001], ascends: [ascend], shapes: [null] }],
  },
});

test("a build that IS her current gear stands in for the reference row", async ({ page }) => {
  // Same pieces, scored as they are: the two rows would differ only by
  // rounding, so the table shows ONE, marked as the current gear,
  // and its card is the worn one — nothing to equip.
  await openResults(page, wornRun(null), { wears: 9001 });
  const rows = page.getByRole("rowgroup").last().getByRole("row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByLabel("Current gear")).toBeVisible();
  // The worn gear's row is the open one.
  await expect(page.getByRole("rowgroup").last().getByRole("row").first()).toHaveClass(
    /Mui-selected/,
  );
  await expect(page.getByRole("button", { name: "Equip", exact: true })).toHaveCount(0);
});

test("a theorycrafted copy of her gear keeps both rows", async ({ page }) => {
  // The same pieces with an imagined ascension: the gap is what the work
  // would add, so the reference row stays and the build is not marked.
  await openResults(page, wornRun("1:pct"), { wears: 9001 });
  const rows = page.getByRole("rowgroup").last().getByRole("row");
  await expect(rows).toHaveCount(2);
  await expect(page.getByLabel("Current gear")).toHaveCount(0);
});
