/**
 * "Save to team" — recording a build as a team member's saved gear.
 *
 * It is a press of its own, never a side effect of equipping, and it sits in
 * two places for the two different acts:
 *
 *  - ONE CHAMPION: a button beside the Results build's pieces, above Equip
 *    and Try-fit. It records the BUILD, so it can be pressed whether the gear goes
 *    on here or in the game.
 *  - A WHOLE TEAM: a press inside the equip dialog, left of the way out, and
 *    visible from the confirm phase on.
 *
 * The two are the SAME act: the gear on screen becomes
 * the team's. So the team press saves what the dialog is PROPOSING, exactly as
 * the card press saves the build it is showing — and once a walk has been
 * through, it saves what actually landed instead, which is the truer answer by
 * then and the one the store will not learn until the next sync.
 *
 * Neither appears on the Teams screen: that one already shows the team's saved
 * gear with Update beside every member.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

/** Kael (60) wears #9001; the run's one build names #9002. BOTH are slot-1
 *  pieces — a snapshot records a piece under ITS OWN slot (`decodePiece`:
 *  slot = kindId), so a fixture mixing slots would land gear in a slot the
 *  build never named. */
const WORN = 9001;
const BUILD_PIECE = 9002;
const SLOT = 1;

function artifactRow(id: number) {
  return {
    id,
    kindId: SLOT,
    rankId: 5,
    rarityId: 4,
    setKindId: 1,
    level: 16,
    ascendLevel: 0,
    readOnly: false,
    primary: { id: 1, isAbsolute: 1, statValue: 1000, glyphValue: 0, mValue: 0 },
    secondary: [],
  };
}

const STORED_RUN = {
  championId: 60,
  builds: [
    {
      score: 1,
      totals: [7000, 0, 0, 0, 0, 0, 0, 0],
      piece_ids: [BUILD_PIECE],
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

/** A team holding Kael, so she is a MEMBER — which is what the offer keys on.
 *  `locked` settles the team: the write would be refused, so nothing is
 *  offered. `member` false leaves her out, the champion-in-no-team case. */
function dumpWith(opts: { member?: boolean; locked?: boolean } = {}) {
  const { member = true, locked = false } = opts;
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  dump.artifacts = { artifacts: [artifactRow(WORN), artifactRow(BUILD_PIECE)] };
  const champs = dump.champions as { champions: { id: number }[] };
  champs.champions = champs.champions.map((c) =>
    c.id === 60 ? { ...c, artifacts: { [String(SLOT)]: WORN } } : c,
  );
  // `lastTeamId` is the key the optimizer's UI memory writes and restores
  // (`saveUi`); `teamId` is the session field, and a dump spelling that leaves
  // the page on the Custom scratch with no team at all.
  dump.ui = { lastChampionId: 60, lastTeamId: member ? "t1" : null };
  dump.runs = { 60: STORED_RUN };
  dump.settings = { 60: STORED_RUN.settings };
  dump.teams = {
    order: ["t1"],
    teams: {
      t1: {
        id: "t1",
        name: "CB team",
        color: null,
        locked,
        entries: { "60": { savedAt: 1_700_000_000_000, gear: { [String(SLOT)]: WORN } } },
        plan: member
          ? {
              members: [
                {
                  heroId: 60,
                  presetId: null,
                  settings: null,
                  linkedAura: true,
                  linkedEnemy: true,
                  linkedPool: true,
                },
              ],
            }
          : null,
      },
    },
  };
  return dump;
}

/** Opens the Optimizer's Results tab with the stored run's build card up. */
async function openResults(page: Page, opts: { member?: boolean; locked?: boolean } = {}) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dumpWith(opts) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText(/^Ran /)).toBeVisible();
}

const saveButton = (page: Page) => page.getByRole("button", { name: "Save to team", exact: true });

/** What the team's saved gear says for slot 1 in the app's LAST team write.
 *
 *  Read as a value rather than as "did a write happen": the Optimizer writes
 *  the team on its own (it seeds a member's settings copy on first read), so
 *  the presence of a `store_save_teams` call says nothing about this feature.
 *  What it saved does. */
async function savedSlot(page: Page) {
  const calls = await readInvokeLog(page);
  const last = calls.filter((c) => c.command === "store_save_teams").pop();
  const teams = (
    last?.args as {
      teams?: {
        teams?: Record<string, { entries?: Record<string, { gear?: Record<string, number> }> }>;
      };
    }
  )?.teams;
  return teams?.teams?.t1?.entries?.["60"]?.gear?.[String(SLOT)];
}

test("the build's press records it as the team's gear", async ({ page }) => {
  await openResults(page);

  // No dialog, no equipping: the press stands beside Equip and Try-fit.
  await saveButton(page).click();
  await expect.poll(() => savedSlot(page)).toBe(BUILD_PIECE);

  // The press stays, spent, so the fact is on screen rather than only in the
  // store.
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeDisabled();
});

test("the press stands first, above Equip and Try-fit", async ({ page }) => {
  await openResults(page);

  // Source order is what a tab-through follows and what the eye reads first.
  const labels = await page
    .getByRole("button")
    .filter({ hasText: /^(Save to team|Equip|Try on)$/ })
    .allInnerTexts();
  expect(labels.slice(0, 3)).toEqual(["Save to team", "Equip", "Try on"]);
});

test("unpressed, nothing is recorded", async ({ page }) => {
  await openResults(page);
  await expect(saveButton(page)).toBeVisible();

  // The team's saved gear still names what it named before — the press is the
  // only thing that changes it.
  expect(await savedSlot(page)).not.toBe(BUILD_PIECE);
});

// The two refusals below assert an ABSENCE, which a broken fixture satisfies
// for free — a screen that offered the press to nobody would pass both. So
// each first proves the press IS offered under the same fixture with only the
// one fact changed, and the refusal is then worth something.
test("a locked team is never offered the press", async ({ page }) => {
  await openResults(page);
  await expect(saveButton(page)).toBeVisible();

  await page.reload();
  await openResults(page, { locked: true });
  await expect(saveButton(page)).toHaveCount(0);
});

test("a champion in no team is never offered the press", async ({ page }) => {
  // Nothing to record into — the offer would name a team she is not in.
  await openResults(page);
  await expect(saveButton(page)).toBeVisible();

  await page.reload();
  await openResults(page, { member: false });
  await expect(saveButton(page)).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// The TEAM press — the equip dialog's own, opened from the Optimizer's queue
// ---------------------------------------------------------------------------

/** Two members with winners, so the rail's "Equip team" has a plan to show and
 *  the dialog proposes one piece each. Team `t1` is editable, which is what
 *  the offer keys on. */
function queueDump(opts: { locked?: boolean } = {}) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  d.settings = { "60": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60 };
  d.artifacts = { artifacts: [artifactRow(WORN), artifactRow(BUILD_PIECE)] };
  d.teams = {
    order: ["t1"],
    teams: {
      t1: {
        id: "t1",
        name: "CB team",
        color: "#4dd0c0",
        locked: opts.locked === true,
        entries: { "60": { savedAt: 1, gear: { [String(SLOT)]: WORN } } },
        plan: { members: [{ heroId: 60 }] },
      },
    },
  };
  d.optimizerQueue = {
    entries: [
      {
        id: "a",
        kind: "team",
        state: "done",
        teamId: "t1",
        reserves: true,
        members: { "60": "done" },
        outcomes: {
          "60": { score: 1200, base: 1000, builds: 1, finishedMs: 1, pieces: [BUILD_PIECE] },
        },
      },
    ],
    reserved: { "a:60": [BUILD_PIECE] },
  };
  return d;
}

const queueCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

/** Opens the queue row's equip dialog, stopping at the CONFIRM phase — before
 *  anything has moved. */
async function openTeamEquip(page: Page, opts: { locked?: boolean } = {}) {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await mockTauri(page, {
    overrides: {
      store_get: queueDump(opts),
      preview_equip_batch: [
        {
          heroId: 60,
          outcome: {
            planned: true,
            route: "bulk",
            steps: [
              {
                slot: SLOT,
                artifactId: BUILD_PIECE,
                displaced: 0,
                fromHero: 0,
                action: "equip",
                done: false,
                error: null,
              },
            ],
          },
          error: null,
        },
      ],
      execute_equip: {
        planned: false,
        route: "bulk",
        steps: [
          {
            slot: SLOT,
            artifactId: BUILD_PIECE,
            displaced: 0,
            fromHero: 0,
            action: "equip",
            done: true,
            error: null,
          },
        ],
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // The kept entries only: the page's own subject waits below as a draft.
  await queueCard(page)
    .locator("[data-queue-entry]:not([data-queue-draft])")
    .getByRole("button", { name: /^Equip( team)?$/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeEnabled();
  return dialog;
}

test("the team press stands in the dialog before anything has moved", async ({ page }) => {
  const dialog = await openTeamEquip(page);

  // The confirm phase still says nothing has changed — and the press is
  // already there, so the user knows the option exists before committing.
  await expect(dialog.getByText(/pieces? would move/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save to team", exact: true })).toBeEnabled();
});

test("pressed at the confirm phase, it records what WOULD be equipped", async ({ page }) => {
  const dialog = await openTeamEquip(page);

  await dialog.getByRole("button", { name: "Save to team", exact: true }).click();
  // The proposed piece, not the one she wears now: the team takes the plan.
  await expect.poll(() => savedSlot(page)).toBe(BUILD_PIECE);
  await expect(dialog.getByRole("button", { name: "Saved", exact: true })).toBeDisabled();
});

test("the press stays Saved while the team already holds what landed", async ({ page }) => {
  // A save made against the plan is spent the moment Equip runs (the walk
  // may land something else) — but here it landed exactly what was saved,
  // and a team that already holds this gear has nothing new to take, so the
  // press stays dimmed.
  const dialog = await openTeamEquip(page);
  await dialog.getByRole("button", { name: "Save to team", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Saved", exact: true })).toBeDisabled();

  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  await expect(dialog.getByText("1 of 1 piece moved")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Saved", exact: true })).toBeDisabled();
});

test("a locked team's dialog is offered no press", async ({ page }) => {
  // Proves the offer is conditional and not merely always drawn: the same
  // fixture with the team settled shows nothing.
  const control = await openTeamEquip(page);
  await expect(control.getByRole("button", { name: "Save to team", exact: true })).toBeVisible();

  await page.reload();
  const dialog = await openTeamEquip(page, { locked: true });
  await expect(dialog.getByRole("button", { name: "Save to team", exact: true })).toHaveCount(0);
});

test("the team dialog tags what it proposes, before anything has moved", async ({ page }) => {
  // The build's Tag menu on Results, in the team equip too:
  // tags are the app's own, so they need no walk.
  const dialog = await openTeamEquip(page);
  await dialog.getByRole("button", { name: "Tag", exact: true }).click();
  await page.getByRole("menuitem", { name: "Tag gear" }).click();
  await page.getByRole("menuitem", { name: "Arena" }).click();
  await expect
    .poll(async () => {
      const w = (await readInvokeLog(page)).filter((c) => c.command === "store_save_tags").pop();
      return (w?.args.tags as { gear?: Record<string, number[]> } | undefined)?.gear;
    })
    .toEqual({ [String(BUILD_PIECE)]: [0] });
});
