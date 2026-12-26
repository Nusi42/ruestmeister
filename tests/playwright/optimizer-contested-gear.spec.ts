/**
 * THE CONTESTED MARK: a build that wants gear the queue already promised
 * somebody else (unconfirmed by the user —
 * which is why this exists).
 *
 * The run queue searches top-down and each entry picks over what the ones
 * above it left, so a result can name pieces an earlier entry has already
 * won. Nothing on the Results table said so: a build you cannot have looked
 * exactly like one you can.
 *
 * RED ▲ for a holder ABOVE the subject — gear she cannot have, because the
 * search that produced these builds never saw those pieces (so a build
 * wearing them came from a past run or a free one). AMBER ▼ for one BELOW —
 * she outranks it, and taking the gear costs that entry its result.
 *
 * The cases that must NOT mark, each of which is a rule rather than an
 * omission:
 *  - a FREE subject honours nothing and reserves nothing, so every piece is
 *    available to it and a mark would be advice against a rule that does not
 *    apply;
 *  - a holder still WAITING holds nothing against anybody — its own search
 *    decides its gear, which is the free-for-all the queue already practised.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The piece both champions want. */
const CONTESTED = 9001;

/** A stored run for champion 60 whose only build wears the contested piece,
 *  so the table has a row to mark. */
const RUN_60 = {
  championId: 60,
  builds: [
    {
      score: 1,
      totals: [7000, 0, 0, 0, 0, 0, 0, 0],
      piece_ids: [CONTESTED],
      sets: [],
      damage: null,
    },
  ],
  survival: false,
  damageRun: false,
  complete: true,
  stoppedConverged: false,
  currentDamage: null,
  currentScore: 0.5,
  settings: { ehpPriority: 100 },
  finishedMs: 1_700_000_000_000,
  elapsedSeconds: 12,
  gearChangedMs: 1,
  poolPieces: 2,
};

/** A queue entry, as the store holds one. */
const entry = (id: string, heroId: number, state: string, reserves = true) => ({
  id,
  kind: "single" as const,
  state,
  heroId,
  presetId: null,
  settings: null,
  reserves,
  reserveTop: reserves ? 1 : 0,
  outcome: null,
  skipped: false,
});

/**
 * Opens champion 60's Results with a queue of two reserving singles.
 * `order` decides whether the OTHER champion (61) sits above or below her,
 * which is the whole of what the mark's colour says.
 */
async function open(
  page: Page,
  {
    order,
    holderState = "done",
    subjectReserves = true,
  }: { order: "holderFirst" | "subjectFirst"; holderState?: string; subjectReserves?: boolean },
) {
  const holder = entry("holder", 61, holderState);
  const subject = entry("subject", 60, "done", subjectReserves);
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  dump.ui = { lastChampionId: 60 };
  dump.runs = { 60: RUN_60 };
  // The live settings ARE the run's, so no staleness line steals the band.
  dump.settings = { 60: RUN_60.settings };
  dump.optimizerQueue = {
    entries: order === "holderFirst" ? [holder, subject] : [subject, holder],
    // The holder won the contested piece. A reserving row that has RUN is
    // what holds gear from the rest of the queue.
    reserved: { holder: [CONTESTED] },
    held: {},
  };

  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText(/^Ran /)).toBeVisible();
}

test("a build wanting gear an EARLIER entry holds is marked, and names the holder", async ({
  page,
}) => {
  await open(page, { order: "holderFirst" });
  // The hover is the sentence; the glyph carries the direction so the mark is
  // never colour alone.
  await expect(
    page.getByRole("img", { name: /Gear kept by .* earlier in the queue/ }),
  ).toBeVisible();
});

test("a build wanting gear a LATER entry holds is marked the other way", async ({ page }) => {
  await open(page, { order: "subjectFirst" });
  await expect(page.getByRole("img", { name: /Gear kept by .* later in the queue/ })).toBeVisible();
});

test("a holder that has not run yet holds nothing against anybody", async ({ page }) => {
  // Its own search is what decides its gear, so what it "holds" is up for
  // grabs until then — the queue's own free-for-all, stated as a rule.
  await open(page, { order: "holderFirst", holderState: "waiting" });
  await expect(page.getByRole("img", { name: /Uses gear held by/ })).toHaveCount(0);
});

test("a FREE subject is never marked — it honours nothing", async ({ page }) => {
  await open(page, { order: "holderFirst", subjectReserves: false });
  await expect(page.getByRole("img", { name: /Uses gear held by/ })).toHaveCount(0);
});

/** One team of both champions, `order` deciding who runs before whom. */
const TEAMS = (order: number[]) => ({
  order: ["p1"],
  teams: {
    p1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
      plan: { members: order.map((heroId) => ({ heroId })) },
    },
  },
});

/** Opens champion 60's Results with ONE team entry fielding both, done, the
 *  team-mate (61) holding the contested piece under her member key. */
async function openTeam(
  page: Page,
  { order, reserves = true }: { order: number[]; reserves?: boolean },
) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  dump.ui = { lastChampionId: 60 };
  dump.runs = { 60: RUN_60 };
  dump.settings = { 60: RUN_60.settings };
  dump.teams = TEAMS(order);
  dump.optimizerQueue = {
    entries: [
      {
        id: "t",
        kind: "team",
        state: "done",
        teamId: "p1",
        reserves,
        members: { "60": "done", "61": "done" },
        skippedMembers: [],
        skipped: false,
        outcomes: {},
      },
    ],
    reserved: { "t:61": [CONTESTED] },
    held: {},
  };
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText(/^Ran /)).toBeVisible();
}

test("a TEAM-MATE who ran before her holds gear she cannot have — named, in the team's order", async ({
  page,
}) => {
  // A member's best build wearing what her team-mate
  // had just won showed no mark at all.
  await openTeam(page, { order: [61, 60] });
  await expect(
    page.getByRole("img", { name: /Gear kept by Athel before them in the team/ }),
  ).toBeVisible();
});

test("a team-mate who runs after her is marked the other way", async ({ page }) => {
  await openTeam(page, { order: [60, 61] });
  const mark = page.getByRole("img", { name: /Gear kept by Athel after them in the team/ });
  await expect(mark).toBeVisible();
  // Its hover shows her, not just says her: face, then the name in the name look.
  await mark.first().hover();
  const plate = page.getByRole("tooltip");
  await expect(plate).toContainText("Gear kept by Athel after them in the team");
  const who = plate.locator("[data-champ-name]");
  await expect(who.locator("[data-portrait]")).toHaveCount(1);
  const name = who.getByText("Athel", { exact: true });
  expect(
    Number(await name.evaluate((el) => getComputedStyle(el).fontWeight)),
  ).toBeGreaterThanOrEqual(600);
});

test("a FREE team's member still sees her team-mates' holds — the internal lock", async ({
  page,
}) => {
  await openTeam(page, { order: [61, 60], reserves: false });
  await expect(
    page.getByRole("img", { name: /Gear kept by Athel before them in the team/ }),
  ).toBeVisible();
});
