/**
 * Tags: the one tagging vocabulary for champions AND
 * gear. What these pin:
 *
 *  - The gear grid selects like the roster (click, ctrl) and its context menu
 *    tags the selection; a tagged card wears the mark, the filter offers
 *    the tag.
 *  - The tag editor adds and deletes; deleting asks first, lifts the tag
 *    off everything, and switches the optimizer's auto-tag off when it was
 *    the one chosen.
 *  - Settings → Tags sets the auto-tag DEPTH (0 = off, up to the best
 *    ten) and picks the tag; a run the user lets finish then tags the
 *    pieces of that many top builds, and a run cancelled early does not.
 *  - A TEAM tags by its own setup, with its own tag — independent of the
 *    app-wide one — and its members obey the same "cancelled tags nothing"
 *    rule.
 *
 * The model's decode rules (`decodeTags`) are pinned in
 * optimizer-stored-shapes.spec.ts; here the surfaces are proved against what
 * the store answers.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog, slow } from "./tauri-mock";
import { pickTeamNamed } from "./picker";
import { fieldRow } from "./fieldRow";
import { runSubject } from "./run-subject";
import { openSettingsTab } from "./nav";

/** The default tags a fresh account starts with, as the store would hold
 *  them once written — "Arena" is id 0, "Optimized for" the last (id 19). */
const ARENA = 0;
const OPTIMIZED_FOR = 19;

/** The default account with piece 9001 tagged "Arena". */
function taggedStore(extra: Record<string, unknown> = {}) {
  return {
    ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
    tags: { gear: { "9001": [ARENA] } },
    ...extra,
  };
}

/** The last tags document the UI wrote. */
async function lastSavedTags(page: Page) {
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_tags");
  return writes.length > 0
    ? (writes[writes.length - 1].args.tags as {
        list: { id: number; label: string }[];
        champions: Record<string, number[]>;
        gear: Record<string, number[]>;
        autoTag: { topN: number; tag: number | null };
        vetoes: { sell: number[]; upgrade: number[] };
      })
    : null;
}

/** The Gear screen reads the STORE, and the mock's store never learns a write:
 *  with the game live, the app's first auto-sync would re-read the pristine
 *  dump over an edit the spec just made. Offline is the honest fixture — the
 *  screen works from the store either way. */
const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

async function openGear(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { bridge_health: OFFLINE, ...overrides } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("2 pieces")).toBeVisible();
}

/** The two fixture cards, in the grid's order (both +16). */
const cards = (page: Page) => page.getByText("+16", { exact: true });

test("a piece selects on click and its context menu tags the selection", async ({ page }) => {
  await openGear(page);
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  // Ctrl-click adds the second; the count follows.
  await cards(page)
    .nth(1)
    .click({ modifiers: ["Control"] });
  await expect(page.getByText("2 selected")).toBeVisible();

  await cards(page).first().click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  // The visible defaults, in id order — hidden ones stay out of the menu.
  await expect(menu.getByRole("menuitem", { name: "Arena" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Optimized for" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Hydra" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Arena" }).click();

  const saved = await lastSavedTags(page);
  expect(saved?.gear).toEqual({ "9001": [ARENA], "9002": [ARENA] });
  // The menu stays open (several tags can be pressed in one visit); closed,
  // both cards wear the mark — an image named for the tag.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.getByRole("img", { name: "Arena" })).toHaveCount(2);
});

test("a tagged card and a bare one are the SAME card — nothing shifts", async ({ page }) => {
  // The rail is absolutely positioned precisely so taking a tag cannot move
  // anything. It did anyway (the icon dropped one row
  // gap): MUI's default Stack spacing is a sibling MARGIN, and its selector
  // gives every child after the first a top margin — the out-of-flow rail
  // still counts as that first child, so the icon row became the second one.
  // `useFlexGap` is the fix; this measures the thing the user saw.
  await openGear(page, { store_get: taggedStore() });
  // Both cards first: read before they render, there is nothing to measure.
  const levels = page.getByText("+16", { exact: true });
  await expect(levels).toHaveCount(2);
  const tops = await Promise.all(
    (await levels.all()).map(async (l) => Math.round((await l.boundingBox())!.y)),
  );
  expect(tops[0]).toBe(tops[1]);
});

test("a tagged piece wears its mark and the filter finds it", async ({ page }) => {
  await openGear(page, { store_get: taggedStore() });
  await expect(page.getByRole("img", { name: "Arena" })).toHaveCount(1);

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  // The Tags row offers what pieces here carry, plus "No tag".
  await page.locator('button[value="0"]').filter({ hasText: "Arena" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();
});

test("the editor adds a tag, and deleting one asks first and lifts it everywhere", async ({
  page,
}) => {
  await openGear(page, {
    store_get: taggedStore({
      tags: {
        gear: { "9001": [ARENA] },
        autoTag: { topN: 1, tag: ARENA },
        // The tag is also both VETOES, so this proves they are cleared by
        // the same write — a veto naming a deleted tag silently protects
        // nothing, which is worse than the auto-tag's dangling pointer.
        vetoes: { sell: [ARENA], upgrade: [ARENA] },
      },
    }),
  });
  await cards(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit tags…" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Tags" }).first();
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "Add tag" }).click();
  let saved = await lastSavedTags(page);
  expect(saved?.list).toHaveLength(21);
  // A rolled name, never "Tag 21", and its field
  // has the focus with the die and the ✕ beside it.
  expect(saved?.list[20]?.id).toBe(20);
  expect(saved?.list[20]?.label).not.toMatch(/^Tag \d+$/);
  expect(saved?.list[20]?.label.length).toBeGreaterThan(0);
  await expect(dialog.getByRole("textbox", { name: "Tag name" }).last()).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Suggest another name" }).last()).toBeVisible();

  // Deleting is a big removal: it asks, says what carries the tag and that
  // turns auto-tagging off — then the tag is gone from the list, off
  // the piece, and the auto-tag is off.
  // Exact: the rolled name above can start with "Arena" too ("Arena Dash").
  await dialog.getByRole("button", { name: "Delete tag Arena", exact: true }).click();
  await expect(page.getByText(/The app removes it from 1 piece\./)).toBeVisible();
  await expect(page.getByText(/turns auto-tagging off/)).toBeVisible();
  await acceptConfirm(page, "Delete");
  saved = await lastSavedTags(page);
  expect(saved?.list.some((s) => s.id === ARENA)).toBe(false);
  expect(saved?.gear).toEqual({});
  expect(saved?.autoTag).toEqual({ topN: 0, tag: null });
  expect(saved?.vetoes).toEqual({ sell: [], upgrade: [] });
  await expect(page.getByRole("img", { name: "Arena" })).toHaveCount(0);
});

/** Lifting every tag off a selection of champions is a big removal: it is
 *  hand-placed work, a Settings veto hangs off the tags, and nothing on
 *  screen would say what came off. So it ASKS, and Cancel means cancel. */
test("clearing a champion's tags asks first, and Cancel keeps them", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      store_get: {
        ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
        // Kael is champion 60 in the fixture roster.
        tags: { champions: { "60": [ARENA] } },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  // Select the row first, so the gesture is the ordinary "act on the
  // selection" one rather than the menu's re-target.
  // Kael BY NAME, never by position: the table sorts, so the first row is
  // not reliably the champion the fixture tagged.
  const openMenu = async () => {
    const row = page.getByRole("table").locator("tbody tr").filter({ hasText: "Kael" }).first();
    await row.click();
    await expect(page.getByText("1 selected")).toBeVisible();
    await row.click({ button: "right" });
    // The tag rows sit in the menu's "Tags" submenu.
    await page.getByRole("menuitem", { name: "Tags", exact: true }).click();
  };

  // Cancelling changes nothing — no write reaches the store at all.
  await openMenu();
  await page.getByRole("menuitem", { name: "Clear tags" }).click();
  await declineConfirm(page);
  expect(await lastSavedTags(page)).toBeNull();

  // Confirming lifts them.
  await openMenu();
  await page.getByRole("menuitem", { name: "Clear tags" }).click();
  await acceptConfirm(page, "Clear");
  expect((await lastSavedTags(page))?.champions).toEqual({});
});

test("clearing a piece's tags asks first too", async ({ page }) => {
  await openGear(page, { store_get: taggedStore() });
  await cards(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Clear tags" }).click();
  await declineConfirm(page);
  expect(await lastSavedTags(page)).toBeNull();

  await cards(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Clear tags" }).click();
  await acceptConfirm(page, "Clear");
  expect((await lastSavedTags(page))?.gear).toEqual({});
});

test("Settings sets the auto-tag depth and picks the tag", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Lists & views");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Tags", { exact: true }) })
    .first();
  await expect(card.getByText("Auto-tag")).toBeVisible();
  // The one card kept per account names it; the app-wide ones name none.
  await expect(card.getByText("Only Test Account", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Only /)).toHaveCount(1);
  // A COUNT now, not a switch: zero is off, and the readout says so.
  const depth = card.getByRole("slider", { name: "Auto-tag builds" });
  await expect(depth).toHaveValue("0");
  await expect(card.getByText("Off", { exact: true })).toBeVisible();

  // Driven by the keyboard — a drag on a 0..10 track lands imprecisely.
  await depth.press("ArrowRight");
  let saved = await lastSavedTags(page);
  // Off the floor lands on the default pointer — "Optimized for".
  expect(saved?.autoTag).toEqual({ topN: 1, tag: OPTIMIZED_FOR });
  await expect(card.getByText("Top 1", { exact: true })).toBeVisible();

  // Deeper marks the runners-up too.
  await depth.press("ArrowRight");
  await depth.press("ArrowRight");
  saved = await lastSavedTags(page);
  expect(saved?.autoTag).toEqual({ topN: 3, tag: OPTIMIZED_FOR });
  await expect(card.getByText("Top 3", { exact: true })).toBeVisible();

  // The picker changes only the tag, and keeps the depth.
  await card.getByRole("combobox").click();
  await page.getByRole("option", { name: "Arena" }).click();
  saved = await lastSavedTags(page);
  expect(saved?.autoTag).toEqual({ topN: 3, tag: ARENA });

  // The editor is one click away here too.
  await card.getByRole("button", { name: "Edit tags…" }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "Tags" }).first()).toBeVisible();
});

// ---- the sell / upgrade vetoes ----------------------------------------------

/** The two vetoes: a tag that forbids the app selling
 *  or upgrading whatever carries it. Two INDEPENDENT lists — "never sell" and
 *  "never spend silver on" are opposite intents — and both offer the same
 *  gear-tag list the optimizer's pool rows do. */
test("Settings vetoes a tag for selling, and upgrading is a separate list", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { store_get: taggedStore() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Lists & views");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Tags", { exact: true }) })
    .first();

  // Empty rows say what nothing-picked MEANS rather than showing a lone button.
  await expect(card.getByText("No tag blocks selling.")).toBeVisible();
  await expect(card.getByText("No tag blocks upgrading.")).toBeVisible();

  // Veto selling with "Arena".
  const sellRow = fieldRow(card, "Never sell");
  await sellRow.getByRole("button", { name: /add/i }).first().click();
  // The catalogue's entries are CHECKABLE MENU ROWS —
  // the same row the champ context menu ticks a tag with — so they answer to
  // `menuitem`, not to the `button` the old toggle-button grid was.
  await page.getByRole("menuitem", { name: /^Arena/ }).click();
  await page.keyboard.press("Escape");
  const saved = await lastSavedTags(page);
  expect(saved?.vetoes.sell).toEqual([ARENA]);
  // The OTHER list is untouched — that separation is the whole point.
  expect(saved?.vetoes.upgrade).toEqual([]);
});

/** A veto is a rule for whatever the tag WILL mark:
 *  every SHOWN tag is offered, used or not, and a hidden one is not. */
test("the vetoes offer every shown tag, used or not, and no hidden one", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const list = [
    { id: ARENA, label: "Arena", color: "#3b82f6", hidden: false },
    { id: 1, label: "Spare", color: "#22c55e", hidden: false },
    { id: 2, label: "Retired", color: "#ef4444", hidden: true },
  ];
  await mockTauri(page, {
    overrides: { store_get: taggedStore({ tags: { list, gear: { "9001": [ARENA] } } }) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Lists & views");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Tags", { exact: true }) })
    .first();
  const upgradeRow = fieldRow(card, "Never upgrade");
  await upgradeRow.getByRole("button", { name: /add/i }).first().click();
  await expect(page.getByRole("menuitem", { name: /^Arena/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Retired/ })).toHaveCount(0);
  // "Spare" marks no piece yet, and can still be vetoed.
  await page.getByRole("menuitem", { name: /^Spare/ }).click();
  await page.keyboard.press("Escape");
  const saved = await lastSavedTags(page);
  expect(saved?.vetoes.upgrade).toEqual([1]);
  expect(saved?.vetoes.sell).toEqual([]);
});

// ---- the optimizer's auto-tag ---------------------------------------------

/** The default account with a stat capture on Kael and an eHP objective on
 *  him — what it takes for Optimize to be enabled — and the auto-tag depth
 *  the case under test needs (0 = off). */
function runnableStore(autoTag: { topN: number; tag: number }) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  dump.settings = { "60": { ehpPriority: 100 } };
  dump.ui = { lastChampionId: 60 };
  dump.tags = { autoTag };
  return dump;
}

/** A finished run as the backend returns it — the top build wears 9001. */
const RUN_RESULT = {
  accountId: "test-social-1",
  championId: 60,
  elapsedMs: 1200,
  outcome: {
    builds: [
      { score: 1, totals: [1000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [9001], sets: [], damage: null },
    ],
    evaluated: 1,
    checked: 1,
    complete: true,
    reduction: [],
  },
  pool: { owned: 2, total: 2 },
  currentDamage: null,
  currentScore: 0.5,
};

/** Three ranked builds: the winner on 9001, then two runners-up. 9002 is
 *  shared, so a deeper tag must not write it twice. */
const RANKED_RESULT = {
  ...RUN_RESULT,
  outcome: {
    ...RUN_RESULT.outcome,
    builds: [
      { score: 1, totals: [1000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [9001], sets: [], damage: null },
      {
        score: 0.9,
        totals: [900, 0, 0, 0, 0, 0, 0, 0],
        piece_ids: [9002, 9003],
        sets: [],
        damage: null,
      },
      {
        score: 0.8,
        totals: [800, 0, 0, 0, 0, 0, 0, 0],
        piece_ids: [9002, 9004],
        sets: [],
        damage: null,
      },
    ],
  },
};

async function openOptimizer(page: Page, overrides: Record<string, unknown>) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

test("a run that was let finish tags its top build with the auto-tag", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableStore({ topN: 1, tag: OPTIMIZED_FOR }),
    optimizer_run_account: RUN_RESULT,
  });
  await expect(page.getByRole("button", { name: "Keep in queue", exact: true })).toBeEnabled();
  await runSubject(page);
  await expect
    .poll(async () => (await lastSavedTags(page))?.gear)
    .toEqual({
      "9001": [OPTIMIZED_FOR],
    });
});

test("the depth decides how many builds are marked, and a shared piece once", async ({ page }) => {
  // Top 2 of three: the winner's 9001 and the runner-up's 9002 + 9003. The
  // third build's 9004 stays clean, and 9002 — which both runners-up wear —
  // is tagged exactly once.
  await openOptimizer(page, {
    store_get: runnableStore({ topN: 2, tag: OPTIMIZED_FOR }),
    optimizer_run_account: RANKED_RESULT,
  });
  await runSubject(page);
  await expect
    .poll(async () => (await lastSavedTags(page))?.gear)
    .toEqual({
      "9001": [OPTIMIZED_FOR],
      "9002": [OPTIMIZED_FOR],
      "9003": [OPTIMIZED_FOR],
    });
});

test("auto-tagging off, or a run cancelled early, tags nothing", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableStore({ topN: 0, tag: OPTIMIZED_FOR }),
    optimizer_run_account: RUN_RESULT,
  });
  await runSubject(page);
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "store_save_run"))
    .toBe(true);
  expect(await lastSavedTags(page)).toBeNull();
});

test("a run cancelled before it converged leaves the tags alone", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableStore({ topN: 1, tag: OPTIMIZED_FOR }),
    optimizer_run_account: slow(RUN_RESULT, 1500),
  });
  await runSubject(page);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  // Stop DROPS the search (the transport's ■): the subject goes back to
  // waiting in the queue, nothing is recorded — and nothing may be tagged.
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  // The row is back in line, and says so with its state mark: Stop leaves the
  // subject where it stood, and the row wears the transport's own ■ until
  // Play picks it up (the live block's subject line carries the same mark).
  await expect(
    page.getByRole("img", { name: "Stopped — “Play” resumes it" }).first(),
  ).toBeVisible();
  expect((await readInvokeLog(page)).some((c) => c.command === "store_save_run")).toBe(false);
  expect(await lastSavedTags(page)).toBeNull();
});

// ---- the TEAM's own tag ---------------------------------------------------

/** A store the optimizer can run a TEAM from: Kael (60) picked and captured,
 *  plus a stored team holding him. */
function teamStore(autoTag: { topN: number; tag: number }) {
  const dump = runnableStore(autoTag);
  dump.teams = {
    order: ["p1"],
    teams: {
      p1: {
        name: "CB team",
        color: "#4dd0c0",
        entries: { "60": { savedAt: 1, gear: { "2": 9002 } } },
      },
    },
  };
  return dump;
}

/** Picks the stored team and opens its setup tab. */
async function openTeamSetup(page: Page) {
  await pickTeamNamed(page, /CB team/);
  await page.getByRole("tab", { name: "Team" }).click();
}

test("a team tags with ITS tag, not the app-wide one", async ({ page }) => {
  // The app-wide auto-tag is OFF and points at "Optimized for". The team
  // names "Arena" — the two settings are independent,
  // so the team's run must mark with Arena and the app-wide pick stays out.
  await openOptimizer(page, {
    store_get: teamStore({ topN: 0, tag: OPTIMIZED_FOR }),
    optimizer_run_account: RUN_RESULT,
  });
  await openTeamSetup(page);
  const tagRow = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("When a member finishes") })
    .first();
  // Switching tagging on picks a tag straight away — no "borrow the
  // app-wide one" option, and never on-with-nothing-chosen.
  await tagRow.getByText("Tag its pieces").locator("..").locator(".MuiSwitch-input").click();
  await expect(tagRow.getByText("pick a tag — nothing is marked yet")).toHaveCount(0);
  await tagRow.getByRole("combobox").click();
  await page.getByRole("option", { name: "Arena" }).click();

  await runSubject(page);
  await expect
    .poll(async () => (await lastSavedTags(page))?.gear)
    .toEqual({
      "9001": [ARENA],
    });
});

test("a team's tag picker offers every shown tag, not only the ones on gear", async ({ page }) => {
  // The picker chooses what the run WILL mark, so a tag no piece carries
  // yet must be on offer once some other tag marks a piece.
  const store = teamStore({ topN: 0, tag: OPTIMIZED_FOR });
  store.tags = { autoTag: { topN: 0, tag: OPTIMIZED_FOR }, gear: { "9002": [ARENA] } };
  await openOptimizer(page, { store_get: store, optimizer_run_account: RUN_RESULT });
  await openTeamSetup(page);
  const tagRow = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("When a member finishes") })
    .first();
  await tagRow.getByText("Tag its pieces").locator("..").locator(".MuiSwitch-input").click();
  await tagRow.getByRole("combobox").click();
  await expect(page.getByRole("option", { name: "Arena" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Optimized for" })).toBeVisible();
});

test("a team member gets the app-wide auto-tag beside the team's own", async ({ page }) => {
  // Independent settings, both applied: the app-wide
  // auto-tag marks the member's top builds, the team's tag its winner.
  await openOptimizer(page, {
    store_get: teamStore({ topN: 1, tag: OPTIMIZED_FOR }),
    optimizer_run_account: RUN_RESULT,
  });
  await openTeamSetup(page);
  const tagRow = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("When a member finishes") })
    .first();
  await tagRow.getByText("Tag its pieces").locator("..").locator(".MuiSwitch-input").click();
  await tagRow.getByRole("combobox").click();
  await page.getByRole("option", { name: "Arena" }).click();

  await runSubject(page);
  await expect
    .poll(async () => (await lastSavedTags(page))?.gear)
    .toEqual({
      "9001": [ARENA, OPTIMIZED_FOR].sort((a, b) => a - b),
    });
});

test("a team member cancelled before it converged tags nothing", async ({ page }) => {
  // The same promise the app-wide auto-tag makes ("a run you cancel tags
  // nothing") — the team branch used to tag on its switch alone.
  await openOptimizer(page, {
    store_get: teamStore({ topN: 0, tag: OPTIMIZED_FOR }),
    optimizer_run_account: slow(RUN_RESULT, 1500),
  });
  await openTeamSetup(page);
  const tagRow = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("When a member finishes") })
    .first();
  await tagRow.getByText("Tag its pieces").locator("..").locator(".MuiSwitch-input").click();
  await runSubject(page);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeVisible();
  expect(await lastSavedTags(page)).toBeNull();
});

// ---- a stored document nobody wrote ----------------------------------------

/** The rename's migration is gone (all data merged), so a row in
 *  the retired shape is simply not a tags document. It must read as the
 *  defaults rather than throw — `decodeTags` is the one tolerant door, and
 *  a surface that renders junk as an empty menu is the failure mode we want.
 *  The decode rules themselves are pinned in optimizer-stored-shapes.spec.ts. */
test("a tags row in an unknown shape falls back to the defaults", async ({ page }) => {
  await openGear(page, {
    store_get: {
      ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
      tags: { labels: ["PvP", "LA"], colors: [], hidden: [1], members: { "60": [ARENA] } },
    },
  });
  await cards(page).first().click({ button: "right" });
  const menu = page.getByRole("menu");
  // The account's own vocabulary, untouched by the junk beside it.
  await expect(menu.getByRole("menuitem", { name: "Arena" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "PvP" })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "Optimized for" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  // And the retired `members` map tagged nobody.
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("img", { name: "Arena" })).toHaveCount(0);
});
