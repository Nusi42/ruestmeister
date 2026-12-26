/**
 * The Candidates panel mounts the Gear screen's SELLFILE section.
 *
 * The point is the CONFLICT: the run's own verdict ("worth searching") and
 * the sellfile's ("sell") meeting on one card, which is impossible to see
 * while the two questions live on separate screens.
 *
 * Both surfaces read the toggles through one hook (`useSfcMode`), so what is
 * guarded here is the WIRING — that the panel supplies the verdict lookup at
 * all. The reading itself (both-on narrows to judged gear, Compare picks a
 * focus rather than filtering) is already pinned on the Gear screen by
 * `gear-sfc.spec.ts`, and duplicating it here would pin the same code twice.
 */
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The panel only mounts once the run has per-piece verdicts — without a stat
 *  capture the tab says so instead, and there is no filter bar to test. Both
 *  pool pieces are "worth searching" (no dominator), which is the state the
 *  sellfile conflict is interesting in: the solver wants a piece the sellfile
 *  would sell. */
const PREVIEW = {
  overrides: {
    optimizer_pool_preview: {
      ...(DEFAULT_RESPONSES.optimizer_pool_preview as Record<string, unknown>),
      verdicts: [
        { id: 9001, beatenBy: null, axes: null },
        { id: 9002, beatenBy: null, axes: null },
      ],
    },
  },
};

/** Both pool pieces judged: the sellfile keeps one and sells the other, so
 *  either toggle narrows the panel to exactly one card. */
const VERDICTS = {
  fileName: "Sellfile_2026-08-20.hsf",
  items: [
    { id: 9001, keep: true, matched: true },
    { id: 9002, keep: false, matched: true, rule: "Dump low Speed sets" },
  ],
};

async function openCandidates(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { ...PREVIEW.overrides, ...overrides } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Candidates", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Candidates", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await layoutSettled(page);
}

/** Opens the filter flyout, where the toggles live.
 *
 *  Settled before returning: the flyout is a MUI `Popover`, which fades in
 *  behind a full-viewport backdrop. Hovering a control while that transition
 *  is still running lands the pointer on the BACKDROP — `elementFromPoint` at
 *  the button's own centre returns `MuiBackdrop-root` — so the tooltip never
 *  opens and the failure reads as a missing hover rather than an early one.
 *  Invisible when this file runs alone (the flyout settles in a frame) and
 *  reproducible under parallel workers, which is `layoutSettled`'s whole
 *  reason for existing. */
async function openFilters(page: Page) {
  await page
    .getByRole("button", { name: /filter/i })
    .first()
    .click();
  await layoutSettled(page);
}

test("the tab is named Gear pool, not Pieces", async ({ page }) => {
  // The tab is the pool: its definition (the Gear pool card) above the pieces
  // it yields. It was "Candidates" while the pool card
  // sat on Slots & Glyphs.
  await openCandidates(page);
  await expect(page.getByRole("tab", { name: "Pieces", exact: true })).toHaveCount(0);
});

test("the sellfile toggles are offered here too, not only on the Gear screen", async ({ page }) => {
  await openCandidates(page, { sfc_verdicts: VERDICTS });
  await openFilters(page);

  // Enabled, not the Gear screen's "nothing uploaded yet" state: the panel
  // supplies the lookup, so the counts are real.
  await expect(page.getByRole("button", { name: "SFC keep" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "SFC sell" })).toBeEnabled();
  // Compare rides along — the whole section is mounted, not half of it.
  await expect(page.getByRole("button", { name: "Scope" })).toBeVisible();
});

test("the toggles narrow the candidates of this run — the conflict made visible", async ({
  page,
}) => {
  // The payoff: both pool pieces are worth searching, and the sellfile sells
  // one of them. Asking for SFC sell leaves exactly that piece on screen —
  // gear the solver wants and the sellfile would throw away.
  await openCandidates(page, { sfc_verdicts: VERDICTS });
  // The filter row's summary counts them; it names its groups too.
  await expect(page.getByText("2 pieces in 1 group", { exact: true })).toBeVisible();

  await openFilters(page);
  await page.getByRole("button", { name: "SFC sell" }).click();
  await expect(page.getByText("1 of 2 pieces in 1 group", { exact: true })).toBeVisible();
});

test("with no sellfile the toggles still show, disabled, exactly as on Gear", async ({ page }) => {
  // The default mock answers null. Hiding them is what made the feature
  // undiscoverable on the Gear screen; the panel must not reintroduce that.
  await openCandidates(page);
  await openFilters(page);

  const keep = page.getByRole("button", { name: "SFC keep" });
  await expect(keep).toBeVisible();
  await expect(keep).toBeDisabled();

  await keep.locator("..").hover();
  await expect(
    page.getByText(/Export a sellfile on the “Sellfile Creator” page first/),
  ).toBeVisible();
});
