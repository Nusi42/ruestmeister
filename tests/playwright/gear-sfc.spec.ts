/**
 * The Gear screen's SellfileCreator surface: what the creator's sellfile says
 * about each piece (two filter toggles), and the selection the creator pushes.
 *
 * Both are one-way. SFC is the WebSocket CLIENT — it uploads a sellfile and
 * pushes its selection; it has no inbound handler for either in reverse, so
 * nothing here drives the creator.
 *
 * The toggles are keep/sell and not keep/sell/safeguarded on purpose: a `.hsf`
 * is the FLATTENED output of SFC's generator and the marker identifying a
 * safeguard-injected rule does not survive into the file, so the third state
 * SFC's own UI shows cannot be answered from what reaches us.
 */
import { SFC_SELLFILE_EVENT } from "../../src/appEvents";
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import {
  DEFAULT_RESPONSES,
  emitSfcSelection,
  emitTauriEvent,
  mockTauri,
  readInvokeLog,
  slow,
} from "./tauri-mock";

/** The Gear screen reads the STORE; offline is the honest fixture (with the
 *  game live the auto-sync re-reads the dump — see tags.spec.ts). */
const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** The fixture's two pieces: the sellfile keeps one and sells the other, so
 *  either toggle narrows to exactly one card. Only the sold piece names a
 *  rule — `RecipeName` is optional, and real exports leave it blank as often
 *  as not, so both paths are exercised. */
const VERDICTS = {
  fileName: "Sellfile_2026-08-20.hsf",
  items: [
    { id: 9001, keep: true, matched: true },
    { id: 9002, keep: false, matched: true, rule: "Dump low Speed sets" },
  ],
};

/** The same verdicts, plus what the SECTION HEADER reads: WHEN the sellfile
 *  arrived. Separate from `VERDICTS` because only the header note needs it —
 *  the toggles never look at it.
 *
 *  A fixed local instant, so the rendered stamp is the same on every run.
 *  Deliberately not `Date.UTC`: `whenStamp` renders in local time, and a UTC
 *  instant lands on a different clock reading (and possibly a different day)
 *  depending on where the suite runs. */
const RECEIVED = new Date(2026, 8, 12, 21, 12);
const VERDICTS_WITH_FILE = { ...VERDICTS, receivedMs: RECEIVED.getTime() };

/**
 * Opens the Gear screen.
 *
 * An uncaught page error fails the test on its own — the guard is an AUTO
 * fixture in `./fixtures`, so every spec in the suite carries it and no
 * helper has to remember to. It has to work that way: a React render that
 * throws blanks the screen without failing an assertion that only looks for
 * text, so the page simply has none and the spec passes. Two crashes reached
 * the user exactly like that (a stale backend payload, then a
 * module-init order bug tsc cannot see) with every spec green.
 */
async function openGear(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { bridge_health: OFFLINE, ...overrides } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("2 pieces")).toBeVisible();
}

/** Opens the filter panel, where the toggles live.
 *
 *  Settled before returning, for the reason spelled out in
 *  `optimizer-candidates-sfc.spec.ts`: the panel fades in behind a backdrop,
 *  and a hover fired mid-transition hits the backdrop rather than the
 *  control. This file's own disabled-toggle hover is the same shape as the
 *  one that failed there. */
async function openFilters(page: Page) {
  await page
    .getByRole("button", { name: /filter/i })
    .first()
    .click();
  await layoutSettled(page);
}

test("before any upload the toggles show, disabled, and say why", async ({ page }) => {
  // The default mock answers null — nothing uploaded. The toggles stay
  // VISIBLE: hiding them made the feature
  // undiscoverable, since nothing on the panel hinted the creator could
  // answer this at all.
  await openGear(page);
  await openFilters(page);

  const keep = page.getByRole("button", { name: "SFC keep" });
  await expect(keep).toBeVisible();
  await expect(keep).toBeDisabled();
  await expect(page.getByRole("button", { name: "SFC sell" })).toBeDisabled();

  // A dead control that explains nothing is the thing to avoid — the hover
  // rides the anchor span, since a disabled button drops its own.
  await keep.locator("..").hover();
  await expect(
    page.getByText(/Export a sellfile on the “Sellfile Creator” page first/),
  ).toBeVisible();
});

test("the section header keeps its note clear of the title", async ({ page }) => {
  // "SELLFILE8452 rules". The note is a
  // `TruncatedText`, which measures through a `display: contents` wrapper —
  // a box the row's gap cannot land on, so the hint sat flush against the
  // caps title. No text assertion could see it: all twenty specs here were
  // green while the header read as one run-on word.
  await openGear(page, { sfc_verdicts: VERDICTS_WITH_FILE });
  await openFilters(page);

  const title = page.getByText("Sellfile", { exact: true });
  const note = page.getByText(/^Received /);
  await expect(title).toBeVisible();
  await expect(note).toBeVisible();

  const [titleBox, noteBox] = [await title.boundingBox(), await note.boundingBox()];
  expect(titleBox).not.toBeNull();
  expect(noteBox).not.toBeNull();
  // Same row, and a real gap between them — the note starts after the title
  // ends, never against it.
  expect(noteBox!.x).toBeGreaterThan(titleBox!.x + titleBox!.width);
});

test("with a sellfile uploaded, each toggle narrows to its own verdict", async ({ page }) => {
  await openGear(page, { sfc_verdicts: VERDICTS });
  await openFilters(page);

  const keep = page.getByRole("button", { name: "SFC keep" });
  const sell = page.getByRole("button", { name: "SFC sell" });
  await expect(keep).toBeVisible();
  await expect(sell).toBeVisible();

  // One piece each — the counts come from the same fixture the grid shows.
  await keep.click();
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();

  // Both on is JUDGED GEAR ONLY — deliberately NOT the framework's "every
  // option on = no filter" collapse (gearSfcVerdict passes no `all`). Both
  // fixture pieces are judged, so the count lands on the whole list. The
  // narrowing it really is shows in "a piece the sellfile never judged
  // matches neither toggle" below, where a piece falls outside both answers.
  await sell.click();
  await expect(page.getByText("2 pieces")).toBeVisible();
});

test("a piece the sellfile never judged matches neither toggle", async ({ page }) => {
  // 9002 is absent from both lists: acquired since the upload, so it has no
  // verdict. Calling that a keep would present a guess as SFC's answer.
  await openGear(page, {
    sfc_verdicts: { fileName: "s.hsf", items: [{ id: 9001, keep: true, matched: true }] },
  });
  await openFilters(page);

  await page.getByRole("button", { name: "SFC keep" }).click();
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();

  // The sellfile sells nothing, so its toggle counts zero and the framework
  // disables it — an unjudged piece is unreachable from either side, which is
  // the point: it is never quietly folded into one of the two answers.
  await expect(page.getByRole("button", { name: "SFC sell" })).toBeDisabled();
});

test("a selection pushed by the creator selects the same pieces here", async ({ page }) => {
  await openGear(page);
  await expect(page.getByText("selected")).toHaveCount(0);

  // SFC pushes its whole selection on every click in its own inspector.
  await emitSfcSelection(page, [9001, 9002]);
  await expect(page.getByText("2 selected")).toBeVisible();

  // It REPLACES rather than adding — a narrower selection in the creator must
  // not leave the earlier pieces selected here.
  await emitSfcSelection(page, [9001]);
  await expect(page.getByText("1 selected")).toBeVisible();

  // A deselect in the creator arrives as an empty array and must clear here,
  // not read as "nothing to do".
  await emitSfcSelection(page, []);
  await expect(page.getByText("selected")).toHaveCount(0);
});

test("a selection pushed while the gear screen is away is waiting on it", async ({ page }) => {
  // The creator is clicked whatever page this app happens to be showing. A
  // listener that lived on the Gear screen heard nothing then, and the
  // selection was simply lost — the app listens instead, and the screen
  // adopts the last push when it mounts.
  await openGear(page);
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("2 pieces")).toHaveCount(0);

  await emitSfcSelection(page, [9001, 9002]);

  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("2 selected")).toBeVisible();
});

test("a push already adopted does not come back over the user's own ticks", async ({ page }) => {
  // The adopt counter's whole job: tell a push this screen has NOT seen from
  // the one it already applied and the user has since ticked away from. The
  // grid RETAINS the selection across a remount, so a counter that reset to 0
  // on mount would re-apply the old push over the ticks the user made after
  // it — a selection silently rewritten by a click made minutes ago.
  await openGear(page);
  await emitSfcSelection(page, [9001, 9002]);
  await expect(page.getByText("2 selected")).toBeVisible();

  // The user narrows it by hand, and SFC pushes nothing further.
  await page.getByText("+16", { exact: true }).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();

  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  // Their tick survives; the stale push does not return.
  await expect(page.getByText("1 selected")).toBeVisible();
});

test("with the rule setting off, the name waits for a toggle", async ({ page }) => {
  // Unasked, the wash alone says which way a piece went — a caption on every
  // card would be noise. Turning a toggle on IS the question, and that is
  // when the rule earns its line.
  //
  // That reading is now what Settings → Gear lists → "Sellfile rule" turns
  // OFF (which reverses it by default for this screen —
  // see gear-verdict-setting.spec.ts). Off, it holds exactly as before.
  const config = structuredClone(DEFAULT_RESPONSES.get_config) as { gear: Record<string, unknown> };
  config.gear = { ...config.gear, show_sfc_verdict: false };
  await openGear(page, { sfc_verdicts: VERDICTS, get_config: config });
  await expect(page.getByText("Dump low Speed sets")).toHaveCount(0);

  await openFilters(page);
  await page.getByRole("button", { name: "SFC sell" }).click();
  await expect(page.getByText("Dump low Speed sets")).toBeVisible();
});

test("the rule line carries the name alone, never the verdict word too", async ({ page }) => {
  // The colour already says keep or sell; repeating it in words is noise.
  await openGear(page, { sfc_verdicts: VERDICTS });
  await openFilters(page);
  await page.getByRole("button", { name: "SFC sell" }).click();

  await expect(page.getByText("Dump low Speed sets")).toBeVisible();
  await expect(page.getByText(/Sell · /)).toHaveCount(0);
});

test("an unnamed rule still answers why the card is coloured", async ({ page }) => {
  // `RecipeName` is optional and real exports leave it blank as often as not;
  // a caption slot with nothing in it would answer nothing.
  await openGear(page, {
    sfc_verdicts: { fileName: "s.hsf", items: [{ id: 9001, keep: true, matched: true }] },
  });
  await openFilters(page);
  await page.getByRole("button", { name: "SFC keep" }).click();

  await expect(page.getByText("Keep", { exact: true })).toBeVisible();
});

test("an older backend payload cannot take the Gear screen down", async ({ page }) => {
  // The backend is a SEPARATE BINARY and can be a different version than the
  // frontend — an app left open across a rebuild, a dev tree mid-build. It
  // once answered with the old `{keep,sell}` id lists while the frontend read
  // `items`, and `for (const item of v.items)` threw inside a render, killing
  // the whole page. The throw itself fails this
  // test through the suite's crash-guard fixture; the assertions below are
  // the second half — that the screen stays USABLE, not merely un-thrown.
  await openGear(page, {
    sfc_verdicts: { fileName: "stale.hsf", keep: [9001], sell: [9002] },
  });

  // The screen is alive and listing gear, not a blank error boundary.
  await expect(page.getByText("2 pieces")).toBeVisible();

  // And it degrades to the honest "no sellfile" state — no invented verdicts.
  await openFilters(page);
  await expect(page.getByRole("button", { name: "SFC keep" })).toBeDisabled();
});

test("both toggles on still names the rules", async ({ page }) => {
  // Everywhere else "every option on" collapses to "no filter" — same rows, so
  // nothing is being asked. Here it does NOT: both on means JUDGED gear only.
  // Collapsing it silently un-asked the question and blanked the captions
  // exactly when the user had turned everything on.
  await openGear(page, { sfc_verdicts: VERDICTS });
  await openFilters(page);

  await page.getByRole("button", { name: "SFC keep" }).click();
  await page.getByRole("button", { name: "SFC sell" }).click();

  await expect(page.getByText("Dump low Speed sets")).toBeVisible();
});

test("unmatched gear says so, and is not dressed up as a decision", async ({ page }) => {
  // Nothing matched it, so it is kept by DEFAULT — a gap in the sellfile
  // rather than an answer, and the card says which.
  await openGear(page, {
    sfc_verdicts: {
      fileName: "s.hsf",
      items: [
        { id: 9001, keep: true, matched: false },
        { id: 9002, keep: false, matched: true, rule: "Dump low Speed sets" },
      ],
    },
  });
  await openFilters(page);
  await page.getByRole("button", { name: "SFC keep" }).click();

  const unmatched = page.getByText("Unmatched", { exact: true });
  await expect(unmatched).toBeVisible();
  // Italic is the cue that no rule covers it — green like any other keep.
  await expect(unmatched).toHaveCSS("font-style", "italic");
});

test("Scope shows a sold piece with its alternatives and hides the rest", async ({ page }) => {
  // The question a sell verdict raises is "compared to WHAT" — Scope answers
  // it by putting the same-set-and-slot gear beside the sold piece.
  await openGear(page, { sfc_verdicts: VERDICTS });
  await openFilters(page);

  const scope = page.getByRole("button", { name: "Scope" });
  await expect(scope).toBeVisible();
  await scope.click();

  // The two fixture pieces are different slots, so neither is the other's
  // alternative: only the sold one belongs to the comparison.
  await expect(page.getByText("1 of 2 pieces in 1 group")).toBeVisible();
});

/** The default account with its two pieces made each other's ALTERNATIVE —
 *  same set, same slot — so Scope has a real comparison to draw: the sold
 *  piece and the kept sibling that would replace it. */
function withSiblings() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  const arts = (base.artifacts as { artifacts: Record<string, unknown>[] }).artifacts;
  return {
    ...base,
    artifacts: { artifacts: arts.map((a) => ({ ...a, kindId: 1, setKindId: 1 })) },
  };
}

/** Opens the Gear screen on the siblings fixture with Scope already on. */
async function openScoped(page: Page) {
  await openGear(page, { sfc_verdicts: VERDICTS, store_get: withSiblings() });
  await openFilters(page);
  await page.getByRole("button", { name: "Scope" }).click();
  // Both belong to the comparison, so nothing is hidden: the summary stays at
  // the whole count (it only reads 'N of M' when rows are missing).
  await expect(page.getByText("2 pieces in 1 group")).toBeVisible();
}

test("Scope keeps both sides of a comparison on screen whichever toggle focuses it", async ({
  page,
}) => {
  // While comparing, "SFC keep" / "SFC sell" choose which end of the
  // comparison LEADS — they do not narrow the rows first. Letting them
  // filter ahead of the grouping is what broke the mode:
  // with "SFC keep" on the sold anchors were gone before any
  // sibling could be found, with "SFC sell" on the alternatives were, and
  // every comparison collapsed to a sold piece standing alone.
  await openScoped(page);

  await page.getByRole("button", { name: "SFC keep" }).click();
  await expect(page.getByText("2 pieces in 1 group")).toBeVisible();

  await page.getByRole("button", { name: "SFC sell" }).click();
  await expect(page.getByText("2 pieces in 1 group")).toBeVisible();

  await page.getByRole("button", { name: "SFC keep" }).click();
  await expect(page.getByText("2 pieces in 1 group")).toBeVisible();
});

test("Scope stays hidden on a surface that does not do sellfiles", async ({ page }) => {
  // It is a sellfile mode; with no sellfile it has nothing to compare.
  await openGear(page);
  await openFilters(page);

  await expect(page.getByRole("button", { name: "Scope" })).toBeDisabled();
});

/**
 * The grid paints FILTERED — never the whole vault first and the filter a
 * moment later.
 *
 * The verdict toggles narrow by what the sellfile says, which is fetched, so
 * a retained "SFC keep" has nothing to narrow by until the answer is in. With
 * a verdict control ENGAGED and no answer yet the screen waits for it; with
 * none engaged it paints at once, unjudged — nothing narrows by a verdict, so
 * nothing waits for one. A REMOUNT paints from the answer the previous mount
 * already had while the refetch runs behind it (the
 * whole vault drew, then the filter applied). Every answer here takes longer
 * than the last assertion allows, so only a paint from the cached answer can
 * satisfy it.
 */
test("a retained verdict filter paints already narrowed on the way back", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: { bridge_health: OFFLINE, sfc_verdicts: slow(VERDICTS, 1_500) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  // Nothing engaged: the grid paints at once, and never the loading line.
  await expect(page.getByText("2 pieces")).toBeVisible();
  await expect(page.getByText("Loading your gear…")).not.toBeVisible();

  // The toggles appear once the sellfile has answered.
  await openFilters(page);
  await expect(page.getByRole("button", { name: "SFC keep" })).toBeVisible({ timeout: 5_000 });
  await page.getByRole("button", { name: "SFC keep" }).click();
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();
  await page.keyboard.press("Escape");

  // Away…
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  // …and back: narrowed at once, well inside the refetch's delay.
  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("1 of 2 pieces")).toBeVisible({ timeout: 1_000 });
});

/**
 * A NEW sellfile re-reads the verdicts and nothing else. It arrives on its
 * own event, not on the account sync epoch: a sync re-decodes the whole
 * account, and a sellfile changes no gear — the grid must keep its
 * selection and never re-fetch the store for it.
 */
test("a new sellfile re-reads the verdicts without touching the account", async ({ page }) => {
  await openGear(page);
  await page.getByRole("button", { name: "Select all" }).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  const calls = async (command: string) =>
    (await readInvokeLog(page)).filter((c) => c.command === command).length;
  const verdictsBefore = await calls("sfc_verdicts");
  const storeBefore = await calls("store_get");

  await emitTauriEvent(page, SFC_SELLFILE_EVENT, null);

  await expect.poll(() => calls("sfc_verdicts")).toBe(verdictsBefore + 1);
  expect(await calls("store_get")).toBe(storeBefore);
  await expect(page.getByText("2 selected")).toBeVisible();
});

/**
 * The THIRD verdict: a rule would have sold the piece and a safeguard kept
 * it. Only a `.sfc` recipe document can say so — a `.hsf` has the marker
 * stripped on export — so the toggle appears only when a verdict actually
 * carries it, rather than offering a question nothing can answer.
 */
const SAFEGUARDED = {
  fileName: "Recipes_2026-09-11.sfc",
  items: [
    { id: 9001, keep: true, matched: true, safeguarded: true },
    { id: 9002, keep: false, matched: true, rule: "Dump low Speed sets" },
  ],
};

test("a safeguarded piece is its own verdict, not folded into keep", async ({ page }) => {
  await openGear(page, { sfc_verdicts: SAFEGUARDED });
  await openFilters(page);

  const safeguarded = page.getByRole("button", { name: "SFC safeguarded" });
  await expect(safeguarded).toBeVisible();

  // It answers for the rescued piece ALONE. Were it folded into "keep", the
  // keep toggle would claim it instead — and the pieces a sellfile came
  // closest to spending would be invisible.
  await safeguarded.click();
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();

  // "SFC keep" no longer counts it, so it disables: the rescued piece is the
  // only one the sellfile keeps, and it is not a plain keep.
  await expect(page.getByRole("button", { name: "SFC keep" })).toBeDisabled();
});

test("without a safeguard in the verdicts, the third toggle is not offered", async ({ page }) => {
  // The .hsf route: no piece can ever be safeguarded, so a toggle for it
  // would count zero forever.
  await openGear(page, { sfc_verdicts: VERDICTS });
  await openFilters(page);

  await expect(page.getByRole("button", { name: "SFC keep" })).toBeVisible();
  await expect(page.getByRole("button", { name: "SFC safeguarded" })).toHaveCount(0);
});

test("a rescued piece names its rescue where a rule name would go", async ({ page }) => {
  await openGear(page, { sfc_verdicts: SAFEGUARDED });
  await openFilters(page);
  // The caption shows only while a verdict toggle is asking.
  await page.getByRole("button", { name: "SFC safeguarded" }).click();
  // The rescued piece names no rule, so the verdict word stands in — and it
  // must be the RESCUE, not "Keep", which would hide what happened.
  await expect(page.getByText("Safeguarded", { exact: true })).toBeVisible();
});
