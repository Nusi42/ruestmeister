/**
 * Staging gear for sale in the game from the Gear screen:
 * the selection row carries two Stage buttons — artifacts and
 * accessories are separate rounds in game — and a Mirror toggle that makes
 * the game and the screen follow each other, the direction set by the
 * game's own sell mode.
 *
 * Pinned here:
 *   - the buttons count the selection per family and sit disabled at zero;
 *   - a round is ONE `sell_stage` call with the family and the ids, no
 *     confirm dialog on the way (nothing is sold — the game's Sell button
 *     is the user's), and the report says so;
 *   - kept pieces (the sellfile, a safeguard, a team's saved gear) are asked
 *     about in groups named by what keeps them; none goes unless picked — a
 *     whole group, a single card, or a Shift range;
 *   - Mirror ON enters no sell mode: the grid is single-select at once, the
 *     whole-list verbs and the Stage buttons are inert, and the one piece is
 *     shared both ways — the piece tapped in the game's gear panel is
 *     selected here, the piece selected here is shown there (`sell_show`),
 *     and neither is sent back where it came from;
 *   - the game entering sell mode flips the grid to multi and pushes the
 *     selection as it stands; with nothing selected here it ADOPTS the
 *     game's own ticks instead of clicking them off;
 *   - SELLING: Mirror syncs after a click settles, and an unselect syncs
 *     the shorter list — the two-way diff the user asked for;
 *   - the game leaving sell mode (Cancel there) turns the grid single again.
 */
import { MIRROR_DEBOUNCE_MS, MIRROR_POLL_MS } from "../../src/api";
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, confirmDialog } from "./confirm";
import {
  afterCalls,
  afterCommand,
  DEFAULT_RESPONSES,
  emitSfcSelection,
  emitTauriEvent,
  mockTauri,
  readInvokeLog,
  storeWithPieces,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openSettingsTab } from "./nav";

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** Long enough for a debounced round to have fired if one was coming — what
 *  a "nothing was sent" assertion waits before it reads the log. */
const SETTLED_MS = MIRROR_DEBOUNCE_MS * 1.5;
/** How many "not selling" reads the game answers before the player presses
 *  Sell there: the read loop polls twice a second while the panel is open,
 *  so this is the window a spec has to toggle Mirror and click a card
 *  first. The accessory specs open a third card and switch the family
 *  filter on the way, so they get twice the reads. */
const READS_BEFORE_SELL = 3;
const READS_BEFORE_SELL_WITH_ACCESSORY = 6;
/** The accessory slot the fixture's extra piece sits in — a ring (see
 *  `ACCESSORY_SLOTS` in src/optimizer/model.ts). */
const RING_SLOT = 7;

async function openGear(page: Page, overrides: Record<string, unknown> = {}, summary = "2 pieces") {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, { overrides: { bridge_health: OFFLINE, ...overrides } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText(summary)).toBeVisible();
}

/** The default account plus one accessory — the fixture's two pieces are
 *  artifacts, and the one-family rule needs the other kind. */
const withAccessory = () => storeWithPieces([{ id: 9003, kindId: RING_SLOT }]);

/** All three cards on one board: the two artifacts AND the accessory.
 *
 *  These specs are about what SELL mode does with a mixed selection — the
 *  game stages one family at a time — so they need both families visible at
 *  once, which the shipped default (one at a time) does not give them. The
 *  setting is turned off here explicitly rather than by clicking the family
 *  buttons: under the default those buttons SWAP families instead of adding
 *  one, so the click that used to bring the accessory in now takes the
 *  artifacts away. */
async function openGearWithAccessory(page: Page, overrides: Record<string, unknown>) {
  const config = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await openGear(
    page,
    {
      get_config: { ...config, gear: { family_exclusive: false } },
      store_get: withAccessory(),
      ...overrides,
    },
    "2 of 3 pieces",
  );
  await page.getByRole("button", { name: "Accessories", exact: true }).click();
  await expect(page.getByText("3 pieces")).toBeVisible();
}

/** The fixture cards (all +16): the two artifacts first, then the accessory
 *  when `withAccessory` is on — the grid's own order. */
const cards = (page: Page) => page.getByText("+16", { exact: true });
const stageArtifacts = (page: Page) => page.getByRole("button", { name: /^Tick \d+ artifacts/ });
const stageAccessories = (page: Page) =>
  page.getByRole("button", { name: /^Tick \d+ accessories/ });
const selectAll = (page: Page) => page.getByRole("button", { name: "Select all" });
const mirror = (page: Page) => page.getByRole("switch", { name: "Mirror" });
const stageCalls = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "sell_stage");
const adoptCalls = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "sell_adopt");
const showCalls = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "sell_show");
const unstageCalls = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "sell_unstage");

test("the Stage buttons count the selection per family and sit disabled at zero", async ({
  page,
}) => {
  await openGear(page);
  await expect(stageArtifacts(page)).toHaveText("Tick 0");
  await expect(stageArtifacts(page)).toBeDisabled();
  await expect(stageAccessories(page)).toHaveText("Tick 0");
  await expect(stageAccessories(page)).toBeDisabled();

  await selectAll(page).click();
  await expect(stageArtifacts(page)).toHaveText("Tick 2");
  await expect(stageArtifacts(page)).toBeEnabled();
  // The fixture has no accessories — that button stays inert.
  await expect(stageAccessories(page)).toBeDisabled();
});

test("a round is one sell_stage call, no confirm, and the report leaves Sell to the user", async ({
  page,
}) => {
  await openGear(page);
  await selectAll(page).click();
  await stageArtifacts(page).click();

  // No confirmation dialog: nothing is sold by this.
  await expect(confirmDialog(page)).toHaveCount(0);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("All 2 pieces ticked", { exact: false })).toBeVisible();
  await expect(
    dialog.getByText("Click Sell in the game to finish", { exact: false }),
  ).toBeVisible();

  const calls = await stageCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0].args).toMatchObject({ family: "artifacts", ids: [9001, 9002] });

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

/** The sellfile's verdicts: `kept` pieces kept by the rule named. */
const keptBy = (rule: string, kept: number[], safeguarded = false) => ({
  sfc_verdicts: {
    ...(DEFAULT_RESPONSES.sfc_verdicts as Record<string, unknown>),
    items: kept.map((id) => ({ id, keep: true, rule, matched: true, safeguarded })),
  },
});
/** The kept-pieces question (`SellKeptDialog`). */
const keptDialog = (page: Page) => confirmDialog(page);
/** A piece card in it — a checkbox named by the piece's set, slot, rank, level. */
const keptCards = (page: Page) => keptDialog(page).getByRole("checkbox", { name: /\(rank/ });

test("kept pieces are asked about by what keeps them, and stay out unless picked", async ({
  page,
}) => {
  await openGear(page, keptBy("Keep speed", [9001]));
  await selectAll(page).click();
  await stageArtifacts(page).click();
  // One group, named by the rule; nothing kept is picked at first.
  const group = keptDialog(page).getByRole("checkbox", { name: "Kept by the rule “Keep speed”" });
  await expect(group).not.toBeChecked();
  await keptDialog(page).getByRole("button", { name: "Tick 1", exact: true }).click();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ ids: [9002] });
});

test("a ticked group joins the round, and the dialog says how many were kept", async ({ page }) => {
  await openGear(page, keptBy("Keep speed", [9001]));
  await selectAll(page).click();
  await stageArtifacts(page).click();
  await keptDialog(page).getByRole("checkbox", { name: "Kept by the rule “Keep speed”" }).check();
  await expect(
    keptDialog(page).getByText("The app would otherwise keep 1 of these."),
  ).toBeVisible();
  await acceptConfirm(page, "Tick 2");
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ ids: [9001, 9002] });
});

test("an open group picks single cards, and Shift and click picks a range", async ({ page }) => {
  await openGear(page, keptBy("Speed sub", [9001, 9002], true));
  await selectAll(page).click();
  await stageArtifacts(page).click();
  const dialog = keptDialog(page);
  // Nothing is ready and nothing picked: there is nothing to tick yet.
  await expect(dialog.getByRole("button", { name: "Tick 0", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Show the pieces" }).click();
  await expect(keptCards(page)).toHaveCount(2);
  await keptCards(page).first().click();
  await expect(dialog.getByText("1 of 2").first()).toBeVisible();
  await keptCards(page).first().click();
  await expect(keptCards(page).first()).not.toBeChecked();
  // A range from the first card clicked to the last.
  await keptCards(page).first().click();
  await keptCards(page)
    .last()
    .click({ modifiers: ["Shift"] });
  await expect(keptCards(page).last()).toBeChecked();
  await acceptConfirm(page, "Tick 2");
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ ids: [9001, 9002] });
});

/** A team whose saved gear holds the fixture's first piece, worn by nobody
 *  the sellfile or a lock would speak for. */
const SAVED_IN_TEAM = {
  store_get: storeWithTeams({
    t1: teamOf([60], { name: "Crew", entries: { "60": { savedAt: 1, gear: { "1": 9001 } } } }),
  }),
};

test("a piece in a team's saved gear asks by the team's name", async ({ page }) => {
  await openGear(page, SAVED_IN_TEAM);
  await selectAll(page).click();
  await stageArtifacts(page).click();
  await keptDialog(page).getByRole("checkbox", { name: "Saved for the team Crew" }).check();
  await acceptConfirm(page, "Tick 2");
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ ids: [9001, 9002] });
});

test("a piece kept for two reasons is in both groups, and one pick picks it in both", async ({
  page,
}) => {
  await openGear(page, { ...SAVED_IN_TEAM, ...keptBy("Keep speed", [9001]) });
  await selectAll(page).click();
  await stageArtifacts(page).click();
  const dialog = keptDialog(page);
  const rule = dialog.getByRole("checkbox", { name: "Kept by the rule “Keep speed”" });
  const team = dialog.getByRole("checkbox", { name: "Saved for the team Crew" });
  await rule.check();
  // The same piece, so the team's group is ticked too — and it counts once.
  await expect(team).toBeChecked();
  await expect(dialog.getByText("1 of 1")).toHaveCount(3);
  await acceptConfirm(page, "Tick 2");
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ ids: [9001, 9002] });
});

test("with Protect saved gear off, a team's saved gear is staged like any other", async ({
  page,
}) => {
  await openGear(page, SAVED_IN_TEAM);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openSettingsTab(page, "Lists & views");
  const guard = page.getByRole("switch", { name: "Protect saved gear" });
  await expect(guard).toBeChecked();
  await guard.click();
  await page.getByRole("button", { name: "Gear", exact: true }).click();
  await selectAll(page).click();
  await stageArtifacts(page).click();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  await expect(page.getByText("Saved for the team", { exact: false })).toHaveCount(0);
});

/** The game in sell mode on the artifacts tab, nothing ticked. */
const SELLING = {
  panelOpen: true,
  sellMode: true,
  family: "artifacts",
  count: 0,
  priceSilver: 0,
  selectedArtifactId: null,
};
/** The gear panel open in game, not selling, nothing tapped. */
const BROWSING = { ...SELLING, sellMode: false, family: null };

test("Mirror on enters no sell mode: the grid goes single and the game's tap is selected here", async ({
  page,
}) => {
  // The gear panel is open in game, not selling, with the second fixture
  // piece tapped open.
  await openGear(page, { sell_status: { ...BROWSING, selectedArtifactId: 9002 } });
  // A wider selection first: the toggle collapses it — nothing is ticked.
  await selectAll(page).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await mirror(page).click();
  // The game's tap wins: exactly the tapped piece is selected, and it is
  // not sent back at the game (it is what the game shows already).
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(selectAll(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Invert selection" })).toBeDisabled();
  // Staging is Mirror's own job now — the buttons wait for the game's Sell.
  await expect(stageArtifacts(page)).toBeDisabled();
  await page.waitForTimeout(SETTLED_MS);
  expect(await stageCalls(page)).toHaveLength(0);
  expect(await adoptCalls(page)).toHaveLength(0);
  expect(await showCalls(page)).toHaveLength(0);
});

test("off sell mode, the piece selected here is shown in the game", async ({ page }) => {
  // The gear panel is open in game, not selling, nothing tapped.
  await openGear(page, { sell_status: BROWSING });
  await mirror(page).click();
  // Nothing selected: nothing to show.
  await page.waitForTimeout(SETTLED_MS);
  expect(await showCalls(page)).toHaveLength(0);
  // Clicking pieces here means "this one", never a pile — and each one is
  // opened in the game after the click settles.
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(async () => (await showCalls(page)).length).toBe(1);
  expect((await showCalls(page))[0].args).toMatchObject({ family: "artifacts", artifactId: 9001 });
  await cards(page).nth(1).click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(async () => (await showCalls(page)).length).toBe(2);
  expect((await showCalls(page))[1].args).toMatchObject({ artifactId: 9002 });
  // Never a tick.
  expect(await stageCalls(page)).toHaveLength(0);
});

test("the game entering sell mode flips Mirror to multi and pushes the selection", async ({
  page,
}) => {
  // The first few reads say "not selling"; then the player presses the
  // game's own Sell button.
  await openGear(page, { sell_status: afterCalls(READS_BEFORE_SELL, BROWSING, SELLING) });
  await mirror(page).click();
  // Single mode while the game says "not selling": the selection is one
  // piece, and the game is not touched.
  await expect(selectAll(page)).toBeDisabled();
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  expect(await stageCalls(page)).toHaveLength(0);
  // Sell mode arrives: the selection as it stands is pushed once…
  await expect.poll(async () => (await stageCalls(page)).length, { timeout: 10_000 }).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ family: "artifacts", ids: [9001] });
  // …and the grid is a pile again.
  await expect(selectAll(page)).toBeEnabled();
  await cards(page).nth(1).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(2);
  expect((await stageCalls(page))[1].args).toMatchObject({ ids: [9001, 9002] });
  expect(await adoptCalls(page)).toHaveLength(0);
});

test("Mirror follows the selection both ways while the game is selling", async ({ page }) => {
  // The game is in sell mode throughout, with nothing ticked.
  await openGear(page, { sell_status: SELLING });
  await mirror(page).click();
  // Nothing selected, nothing ticked there: nothing to push or adopt.
  await expect(selectAll(page)).toBeEnabled();
  await expect(stageArtifacts(page)).toBeDisabled();

  await cards(page).first().click();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ family: "artifacts", ids: [9001] });

  // Adding a second piece syncs the longer list…
  await cards(page).nth(1).click();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(2);
  expect((await stageCalls(page))[1].args).toMatchObject({ ids: [9001, 9002] });

  // …and clicking a selected piece again takes it OUT, so the game unticks it.
  await cards(page).first().click();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(3);
  expect((await stageCalls(page))[2].args).toMatchObject({ ids: [9002] });
  expect(await adoptCalls(page)).toHaveLength(0);
});

test("Mirror warns about the kept pieces it leaves out, and ticks the ones let go", async ({
  page,
}) => {
  await openGear(page, { sell_status: SELLING, ...keptBy("Keep speed", [9001]) });
  await mirror(page).click();
  // The switch's own row: the nav rail draws the same one, its lines below.
  const row = mirror(page).locator("xpath=ancestor::div[contains(@class,'MuiStack-root')][1]");
  const layout = async () => ({
    switch: await mirror(page).boundingBox(),
    all: await selectAll(page).boundingBox(),
    row: await row.boundingBox(),
  });
  await selectAll(page).click();
  // The kept piece is held back from the game's ticks…
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ ids: [9002] });
  // …and the warning beside the switch says so and opens the question.
  const warning = page.getByRole("button", { name: "1 kept piece not ticked" });
  await expect(warning).toBeVisible();
  const withWarning = await layout();
  await warning.click();
  await keptDialog(page).getByRole("checkbox", { name: "Kept by the rule “Keep speed”" }).check();
  await acceptConfirm(page, "Tick 2");
  // Let go: Mirror ticks it now, and the warning is gone.
  await expect.poll(async () => (await stageCalls(page)).length).toBe(2);
  const ids = (await stageCalls(page))[1].args.ids as number[];
  expect([...ids].sort((a, b) => a - b)).toEqual([9001, 9002]);
  await expect(warning).toHaveCount(0);
  // The warning sat in a slot kept for it: nothing around it moves as it goes.
  expect(await layout()).toEqual(withWarning);
});

test("sell mode with nothing selected here adopts the game's own ticks", async ({ page }) => {
  // The player ticked both pieces by hand before Mirror went on.
  await openGear(page, { sell_status: { ...SELLING, count: 2 }, sell_adopt: [9001, 9002] });
  await mirror(page).click();
  await expect.poll(async () => (await adoptCalls(page)).length).toBe(1);
  // The hand-placed ticks become the selection here — BOTH (the grid is a
  // pile by the time they land, not single) — and are NOT pushed back at
  // the game (they are already ticked there).
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.waitForTimeout(SETTLED_MS);
  expect(await stageCalls(page)).toHaveLength(0);
});

test("the game entering sell mode keeps the selection and stages its family", async ({ page }) => {
  // Following, an artifact selected here; then the player presses Sell in
  // game while the panel happens to sit on the ACCESSORIES tab.
  await openGearWithAccessory(page, {
    sell_status: afterCalls(READS_BEFORE_SELL_WITH_ACCESSORY, BROWSING, {
      ...SELLING,
      family: "accessories",
    }),
  });
  await mirror(page).click();
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  // The tab sell mode opened on is not a choice the player made — they
  // picked this piece here and then pressed Sell. The selection stands and
  // ITS family is staged; the driver switches the tab for it.
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ family: "artifacts", ids: [9001] });
  await expect(page.getByText("1 selected")).toBeVisible();
});

test("an accessory selected when sell mode opens is staged, not dropped", async ({ page }) => {
  // The reported bug: sell mode opens on the ARTIFACTS tab —
  // where the panel usually sits — with an accessory selected here. The tab
  // used to be read as the player's choice, which threw the selection away
  // and pushed an empty artifacts set, so nothing was ever ticked.
  await openGearWithAccessory(page, {
    sell_status: afterCalls(READS_BEFORE_SELL_WITH_ACCESSORY, BROWSING, SELLING),
  });
  await mirror(page).click();
  await cards(page).nth(2).click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ family: "accessories", ids: [9003] });
  await expect(page.getByText("1 selected")).toBeVisible();
});

test("while selling, the family touched last wins", async ({ page }) => {
  await openGearWithAccessory(page, { sell_status: SELLING });
  await mirror(page).click();
  await expect(selectAll(page)).toBeEnabled();
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ family: "artifacts", ids: [9001] });
  // The accessory joins: the artifact leaves, and the game is shown the
  // accessories tab with it.
  await cards(page).nth(2).click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(2);
  expect((await stageCalls(page))[1].args).toMatchObject({
    family: "accessories",
    ids: [9003],
  });
  // …and back: the SAME artifact as before drops the accessory, and is
  // pushed again — the tab switch dropped its tick, so "the same set as
  // last time" is no reason to stay quiet.
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(3);
  expect((await stageCalls(page))[2].args).toMatchObject({
    family: "artifacts",
    ids: [9001],
  });
});

test("Mirror keeps ticking the game from another page, on the creator's selection", async ({
  page,
}) => {
  // The workflow this exists for: Mirror on, the
  // game selling, then off to the creator to pick gear there. The Gear
  // screen used to UNMOUNT on the way, taking Mirror's read loop and driver
  // with it — the creator's selection reached the app and then sat there
  // until the user navigated back. Mirror on now keeps that screen mounted
  // behind whatever page is showing, so the ticks land as they are picked.
  await openGear(page, { sell_status: SELLING });
  await mirror(page).click();
  await expect(selectAll(page)).toBeEnabled();

  await page.getByRole("button", { name: "Champions", exact: true }).click();
  // Mounted but HIDDEN — `display: none` takes it out of the layout, so it
  // cannot touch the page the user is actually looking at. Still in the DOM
  // is the whole point: that is what keeps Mirror running.
  await expect(page.getByText("2 pieces")).toBeHidden();

  // SFC pushes its whole selection on every click in its own inspector, with
  // its picker on SELL — the creator is choosing gear to sell.
  await emitSfcSelection(page, [9001, 9002], { sell: true });

  // The game is ticked WITHOUT going back to the Gear screen.
  // Exactly ONE round: nothing before it (sell mode opened with nothing
  // selected and nothing ticked — no empty round), and nothing after. The
  // read loop skips while a round drives, so a read logged after the stage
  // call marks the round finished; a second read is a poll step later than
  // that, past the debounce of any follow-up the grid's selection could
  // have asked for — which would then sit in the log ahead of it.
  await expect
    .poll(
      async () => {
        const log = await readInvokeLog(page);
        const staged = log.findIndex((c) => c.command === "sell_stage");
        if (staged < 0) return 0;
        return log.slice(staged).filter((c) => c.command === "sell_status").length;
      },
      { timeout: 10_000 },
    )
    .toBeGreaterThanOrEqual(2);
  expect(MIRROR_DEBOUNCE_MS).toBeLessThan(MIRROR_POLL_MS);
  expect(await stageCalls(page)).toHaveLength(1);
  expect((await stageCalls(page))[0].args).toMatchObject({
    family: "artifacts",
    ids: [9001, 9002],
  });
});

test("the creator's sell picker puts the game into sell mode and stages the push", async ({
  page,
}) => {
  // We announce SFC's `autoSellSupported`, which turns the creator's picker
  // into a sell/view state. Sell is an INSTRUCTION, so a push made while the
  // game merely BROWSES still reaches the sell screen: `sell_stage` enters
  // sell mode on its way in. This is the one path that opens it without the
  // player's own button — a remote sell toggle IS the deliberate press.
  await openGear(page, { sell_status: BROWSING });
  await mirror(page).click();
  // Following, so the grid is SINGLE and Select all is off — Mirror on
  // enters no sell mode by itself. That is exactly the state the creator's
  // instruction has to be able to change.
  await expect(selectAll(page)).toBeDisabled();

  await emitSfcSelection(page, [9001, 9002], { sell: true });

  await expect.poll(async () => (await stageCalls(page)).length, { timeout: 10_000 }).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({
    family: "artifacts",
    ids: [9001, 9002],
  });
  // Staging is what enters sell mode; nothing cancels on the way.
  expect(await unstageCalls(page)).toHaveLength(0);

  // …and it STAYS staged. The grid has to widen the moment the push is
  // dispatched, not when a read confirms sell mode a poll later: a still
  // single-select grid keeps ONE of the pushed ids and drops the rest, and
  // the app → game effect then reads that collapsed selection as the truth
  // and unticks everything the push just staged, one piece at a time
  // ("it first selects the pieces, then unselects them").
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.waitForTimeout(SETTLED_MS);
  const after = await stageCalls(page);
  expect(after, "no follow-up round may narrow the push").toHaveLength(1);
  expect(after[0].args).toMatchObject({ family: "artifacts", ids: [9001, 9002] });
});

/** The reported flow, exactly: a fresh app, Mirror
 *  on, switch to the creator, and select ACCESSORIES there while its picker is
 *  in sell mode.
 *
 *  The Gear screen ships showing one family at a time, artifacts first. The
 *  grid's `selection` counts only pieces it still SHOWS, so an accessory push
 *  landed checked-but-hidden and Mirror read an EMPTY selection — then synced
 *  that over the round the push had just staged, taking every tick off again
 *  one at a time. This uses the SHIPPED default deliberately; the helper the
 *  other accessory specs use turns it off, which is why none of them saw it.
 *
 *  One family at a time is the default, so the filter SWAPS to the pushed
 *  family rather than putting both on — both on is a state the buttons
 *  themselves refuse to make under that setting. */
test("a creator push of a hidden family shows that family instead of losing it", async ({
  page,
}) => {
  await openGear(
    page,
    {
      store_get: withAccessory(),
      // Sell mode because `sell_stage` ENTERED it (the driver's
      // `ensure_sell_mode`) — a fixture answering "browsing" for ever after
      // that round describes a game which cannot exist, and would leave the
      // grid single-select so the untick this spec guards never even runs.
      sell_status: afterCommand("sell_stage", BROWSING, { ...SELLING, family: "accessories" }),
    },
    "2 of 3 pieces",
  );
  await mirror(page).click();
  // Artifacts only: the accessory is owned but not on the board.
  await expect(page.getByText("2 of 3 pieces")).toBeVisible();

  await emitSfcSelection(page, [9003], { sell: true });

  // The push is staged...
  await expect.poll(async () => (await stageCalls(page)).length, { timeout: 10_000 }).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({
    family: "accessories",
    ids: [9003],
  });
  // ...the screen now SHOWS the family it was told to act on, and ONLY it:
  // one at a time is the setting, so the push swapped rather than widened.
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(page.getByText("1 of 3 pieces")).toBeVisible();
  // One family at a time is a tab strip.
  await expect(page.getByRole("tab", { name: "Accessories", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tab", { name: "Artifacts", exact: true })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  // ...and no follow-up round takes the tick off again.
  await page.waitForTimeout(SETTLED_MS);
  expect(await stageCalls(page), "the push must not be synced away").toHaveLength(1);
});

/** The selection and the filter are two lists: a piece a filter hides stays
 *  ticked, and Mirror stages it like any other (a
 *  "Lv ≤ 7" filter hid a pushed level-8 piece, which went up in the game and
 *  straight back down, because the sync after sell mode opened read only the
 *  SHOWN selection). The sell guard, not the filter, decides what is held. */
test("a creator push keeps a piece a filter hides ticked in the game", async ({ page }) => {
  await openGear(
    page,
    {
      // A third artifact the game reworked — the filter below shows it alone.
      store_get: storeWithPieces([{ id: 9004, rerollsCount: 1 }]),
      sell_status: afterCommand("sell_stage", BROWSING, SELLING),
    },
    "3 pieces",
  );
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  const row = page.locator("div", { has: page.getByText("Reworked", { exact: true }) }).last();
  await row.getByRole("button", { name: "Reworked", exact: true }).click();
  await expect(page.getByText("1 of 3 pieces")).toBeVisible();
  await page.keyboard.press("Escape");
  await mirror(page).click();

  // 9001 is hidden by the filter, 9004 is shown.
  await emitSfcSelection(page, [9001, 9004], { sell: true });

  await expect.poll(async () => (await stageCalls(page)).length, { timeout: 10_000 }).toBe(1);
  await page.waitForTimeout(SETTLED_MS * 2);
  for (const call of await stageCalls(page)) {
    expect([...(call.args.ids as number[])].sort(), "no round may untick the hidden piece").toEqual(
      [9001, 9004],
    );
  }
});

/** The game sells ONE tab at a time, so a creator push holding both families
 *  cannot be obeyed whole. The bigger side wins (`leadFamily`), the other is
 *  dropped from the selection, and only the winner's ids ever reach the game —
 *  the widened filter shows both families but never asks the game for both. */
test("a mixed creator push goes to one family, and the other is dropped", async ({ page }) => {
  await openGear(
    page,
    {
      store_get: withAccessory(),
      // The status reports sell mode because `sell_stage` ENTERED it — the
      // game cannot answer "browsing" after the round that entered it, and a
      // fixture that does describes a game which cannot exist.
      sell_status: afterCommand("sell_stage", BROWSING, { ...SELLING, family: "artifacts" }),
    },
    "2 of 3 pieces",
  );
  await mirror(page).click();
  // Two artifacts and one accessory in ONE push.
  await emitSfcSelection(page, [9001, 9002, 9003], { sell: true });

  await expect
    .poll(async () => (await stageCalls(page)).length, { timeout: 10_000 })
    .toBeGreaterThan(0);
  // Artifacts lead (two against one) and the accessory never reaches the game.
  for (const call of await stageCalls(page)) {
    expect(call.args).toMatchObject({ family: "artifacts" });
    expect(call.args.ids).not.toContain(9003);
  }
  // The selection settles on the winning family and STAYS there — no slow
  // one-by-one unticking behind it.
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.waitForTimeout(SETTLED_MS * 2);
  await expect(page.getByText("2 selected")).toBeVisible();
});

test("the creator's view picker cancels the game's sell mode, whoever started it", async ({
  page,
}) => {
  // View is the other half of the same instruction, and it cancels
  // UNCONDITIONALLY — this fixture is selling before
  // the creator says a word, so the sell mode being dropped here is one the
  // PLAYER started. The creator's toggle is the one control that speaks for
  // both; honouring it only for sell modes we opened would make the same
  // click mean two things.
  await openGear(page, { sell_status: SELLING });
  await mirror(page).click();
  await expect(selectAll(page)).toBeEnabled();

  await emitSfcSelection(page, [9001], { sell: false });

  await expect.poll(async () => (await unstageCalls(page)).length, { timeout: 10_000 }).toBe(1);
  // Cancelling is the whole round — a view push never ticks anything.
  expect(await stageCalls(page)).toHaveLength(0);
});

test("the creator's push does nothing to the game while Mirror is off", async ({ page }) => {
  // The toggle is what grants the creator the game. With Mirror off a push
  // is a highlight and no more — it must neither tick nor cancel, or the
  // creator would be driving a game the user never handed it.
  await openGear(page, { sell_status: SELLING });

  await emitSfcSelection(page, [9001, 9002], { sell: true });
  await page.waitForTimeout(SETTLED_MS);
  expect(await stageCalls(page)).toHaveLength(0);

  await emitSfcSelection(page, [9001], { sell: false });
  await page.waitForTimeout(SETTLED_MS);
  expect(await unstageCalls(page)).toHaveLength(0);
  // The selection still lands, though: that half was never Mirror's.
  await expect(page.getByText("1 selected")).toBeVisible();
});

test("with Mirror off the gear screen still unmounts when it is left", async ({ page }) => {
  // The mounting above is Mirror's alone: a user who never turns it on pays
  // nothing for it, and the screen keeps rebuilding from the store as every
  // other page does.
  await openGear(page, { sell_status: SELLING });
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("2 pieces")).toHaveCount(0);

  await emitSfcSelection(page, [9001, 9002], { sell: true });

  await page.waitForTimeout(SETTLED_MS);
  expect(await stageCalls(page)).toHaveLength(0);
});

test("the game leaving sell mode turns the grid single again", async ({ page }) => {
  // Selling for the first few reads; then the player presses Cancel there.
  await openGear(page, { sell_status: afterCalls(READS_BEFORE_SELL, SELLING, BROWSING) });
  await mirror(page).click();
  await expect(selectAll(page)).toBeEnabled();
  await selectAll(page).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  // Cancel in game: one piece again, and nothing is pushed after.
  await expect(selectAll(page)).toBeDisabled({ timeout: 10_000 });
  await expect(page.getByText("1 selected")).toBeVisible();
  const pushed = (await stageCalls(page)).length;
  await cards(page).first().click();
  await page.waitForTimeout(SETTLED_MS);
  expect(await stageCalls(page)).toHaveLength(pushed);
});

test("a tick the family tabs hide can still be cleared", async ({ page }) => {
  await openGear(page, { store_get: withAccessory() }, "2 of 3 pieces");
  const clear = page.getByRole("button", { name: "Clear selection" });
  await page.getByRole("tab", { name: "Accessories", exact: true }).click();
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  // Artifacts shown: the accessory's tick is hidden, and still clearable.
  await page.getByRole("tab", { name: "Artifacts", exact: true }).click();
  await expect(page.getByText("1 selected")).toBeHidden();
  await expect(clear).toBeEnabled();
  await clear.click();
  await expect(clear).toBeDisabled();
});

test("while selling, the Artifacts tab turns the game's tab and drops the accessory", async ({
  page,
}) => {
  // The reported bug: after an accessory sell the guard held
  // back, the game stayed on its accessories tab with that tick, and every
  // artifact ticked here was narrowed away again.
  await openGear(
    page,
    { store_get: withAccessory(), sell_status: { ...SELLING, family: "accessories" } },
    "2 of 3 pieces",
  );
  await mirror(page).click();
  await page.getByRole("tab", { name: "Accessories", exact: true }).click();
  await cards(page).first().click();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(1);
  expect((await stageCalls(page))[0].args).toMatchObject({ family: "accessories", ids: [9003] });

  await page.getByRole("tab", { name: "Artifacts", exact: true }).click();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(2);
  expect((await stageCalls(page))[1].args).toMatchObject({ family: "artifacts", ids: [] });

  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(async () => (await stageCalls(page)).length).toBe(3);
  expect((await stageCalls(page))[2].args).toMatchObject({ family: "artifacts", ids: [9001] });
  await page.waitForTimeout(SETTLED_MS);
  await expect(page.getByText("1 selected")).toBeVisible();
});

test("an agent reads and switches Mirror, the Gear page opened for it", async ({ page }) => {
  // Mirror's tools: what the switch and the kept-pieces
  // dialog do, an agent does through gear.mirror; gear.mirrorState reads it.
  const config = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...config,
        agent: { ...(config.agent as object), enabled: true, allow_game: true },
      },
    },
  });
  await page.goto("/");
  const call = (name: string, args: Record<string, unknown>, id: number) =>
    emitTauriEvent(page, AGENT_CALL_EVENT, {
      id,
      method: "tools/call",
      params: { name: "ruestmeister.call", arguments: { name, args } },
      elicit: false,
    });
  const reply = async (id: number) =>
    (await readInvokeLog(page)).find((c) => c.command === "agent_reply" && c.args.id === id)?.args
      .result as { isError?: boolean; content: { text: string }[] } | undefined;

  await call("gear.mirrorState", {}, 1);
  await expect.poll(async () => (await reply(1))?.content[0]?.text).toMatch(/"on":false/);
  await expect(mirror(page)).not.toBeChecked();

  await call("gear.mirror", { on: true }, 2);
  // A game action asks the user first, in the app.
  await acceptConfirm(page, "Continue");
  await expect.poll(async () => (await reply(2))?.content[0]?.text).toMatch(/"on":true/);
  await expect(mirror(page)).toBeChecked();
});
