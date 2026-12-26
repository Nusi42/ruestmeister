import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The subject dialog's COMMITTING PRESS, matched once.
 *
 * The press says only what it does: NEW where it MAKES
 * something — a team out of ticked champions, a team out of a battle's
 * champions — UPDATE where the edit lands on the unnamed team already on
 * screen, and OK where it takes a thing that already exists: one champion,
 * or a stored team. No counts, no names; the list above already shows what
 * is picked.
 *
 * A spec that drives the dialog almost never cares which of the three it is
 * looking at — it cares that the dialog commits — so it matches both here. A
 * spec that DOES care asks for the exact one
 * (`getByRole("button", { name: "OK", exact: true })`); that is the point of
 * the assertion, and it should not come from here.
 */

/** Either of the dialog's two committing presses. */
export const APPLY_PICKS = /^(OK|New|Update)$/;

/**
 * THE SUBJECT BUTTON — the Optimizer header's one control for what the page
 * is about (the champion and the team merged).
 *
 * It carries its own `aria-label`, so a spec names it rather than matching
 * the text it happens to be drawing: with a team up that text is the team's
 * name over its place, with one champion it is her name over her level, and
 * a spec that opens the picker cares about none of it.
 */
export const SUBJECT_BUTTON = "Champion or team";

/**
 * THE WHOLE subject control — the opener AND the face strip beside it.
 *
 * The two are siblings inside one framed box rather than one nested in the
 * other, because a face takes its own click ("work on this member") and a
 * button inside a button is invalid HTML. So a spec reading the PORTRAITS
 * asks for the frame; a spec pressing the opener asks for `SUBJECT_BUTTON`.
 */
export function subjectFrame(page: Page) {
  return page.locator("*", { has: page.getByRole("button", { name: SUBJECT_BUTTON }) }).last();
}

/**
 * BUILD A TEAM through the dialog — say "A team", tick each of them, commit.
 *
 * The dialog's mode is EXPLICIT and seeded from what
 * is on screen, so with no team up it opens on ONE CHAMPION, where a click
 * replaces rather than accumulates. A spec that means to build a team says
 * so, exactly as the user does.
 */
export async function buildTeam(page: Page, names: string[]) {
  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "A team" }).click();
  // The dialog SEEDS its ticks from what is on screen (the lone champion, or
  // the team's members), and a tick that is already there would come OFF
  // under the click below. A spec naming the whole team means exactly those,
  // so it starts from nothing — the roster's own "Clear selection".
  const clear = dialog.getByRole("button", { name: "Clear selection" });
  if (await clear.isEnabled()) await clear.click();
  for (const name of names) await dialog.getByText(name, { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();
  return dialog;
}

/**
 * Open the subject dialog on the tab a spec needs.
 *
 * It opens on Team only when a STORED team is on screen;
 * everything else — a lone champion, and an UNNAMED team, which
 * is the one you are still building — opens on Champions. So a spec that
 * wants a particular list says which, rather than depending on what happened
 * to be on screen.
 */
export async function openSubject(
  page: Page,
  tab?: "Champions" | "Team" | "Past battle",
  opener: string | RegExp = SUBJECT_BUTTON,
) {
  await page.getByRole("button", { name: opener }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (tab != null) await dialog.getByRole("tab", { name: tab }).click();
  return dialog;
}

/** Put a stored team on screen through the dialog's Team tab — the gesture
 *  that used to be "open the team picker, click its menu row". */
export async function pickTeamNamed(page: Page, name: string | RegExp) {
  const dialog = await openSubject(page, "Team");
  // A DOUBLE click: the list selects on a single one and commits from the
  // footer's press, and a spec that just wants the
  // team on screen wants both halves in one gesture — which is exactly what
  // the double click is for.
  await dialog.getByRole("menuitem").filter({ hasText: name }).first().dblclick();
  await expect(dialog).toHaveCount(0);
}

/**
 * Make ONE champion the subject — which is single-champion mode.
 *
 * The mode is SAID, not counted: the dialog's footer
 * carries a two-button switch, and "One champion" puts the table in `pick`,
 * where a plain click REPLACES the selection. So the gesture is three
 * presses whatever was ticked before — say "One champion", click her row,
 * commit — and the press is a plain "OK": she already exists, it only takes
 * her.
 *
 * It does NOT wait for the dialog to go: narrowing a draft below two
 * champions raises the discard question on top of it, and the specs that
 * drive this are the ones that answer it.
 */
export async function pickOnlyChampion(page: Page, name: string) {
  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "One champion" }).click();
  await dialog.getByText(name, { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();
  return dialog;
}

/* ── THE BATTLE SCREEN'S SUBJECT DIALOG ─────────────────────────────────────
   The same dialog frame and the same three tabs behind a different opener,
   so it is driven through `openSubject` rather than a second spelling of the
   open sequence. What differs is the press: every tab commits with "Pick",
   and "View" / "Go there" stand beside it. */

/** The Battle bar's subject button: "Pick a team" with nothing picked, the
 *  team's name once there is one. */
export const BATTLE_SUBJECT_BUTTON = /^(Pick a team|Team:)/;

export function openBattleSubject(page: Page, tab?: "Champions" | "Team" | "Past battle") {
  return openSubject(page, tab, BATTLE_SUBJECT_BUTTON);
}

/** MARK a stored team's row and leave the dialog open — for a spec that
 *  presses something other than Pick ("Go there"). */
export async function markBattleTeam(page: Page, name: string | RegExp) {
  const dialog = await openBattleSubject(page);
  await dialog.getByRole("menuitem").filter({ hasText: name }).first().click();
  return dialog;
}

/** PICK THE SUBJECT through the one door: open the dialog, click the row,
 *  press Pick. A click marks the row and the press commits (a double click
 *  still does both); Pick also fields the squad on the game's own picker
 *  where one is already open. */
export async function pickBattleTeam(page: Page, name: string | RegExp) {
  const dialog = await markBattleTeam(page, name);
  await dialog.getByRole("button", { name: "Pick", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** Tick champions on the Champions tab and Pick — they ARE the team, an
 *  unnamed one the Run card plays as it stands. */
export async function pickBattleChampions(page: Page, names: string[]) {
  const dialog = await openBattleSubject(page, "Champions");
  for (const name of names) await dialog.getByText(name, { exact: false }).first().click();
  await dialog.getByRole("button", { name: "Pick", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** OPENS THE PAST-BATTLE LIST. The bar's own "Which battle" picker is gone:
 * watching a battle and fielding its team are two
 *  presses under this one list. Returns the dialog, for a spec that wants to
 *  assert what the list holds. */
export function openPastBattles(page: Page) {
  return openBattleSubject(page, "Past battle");
}

/** Picks an archived fight by an opponent portrait and presses VIEW — the
 *  gesture that used to be one click in the bar's picker. */
export async function viewPastBattle(page: Page, opponent: string | RegExp) {
  const dialog = await openPastBattles(page);
  await dialog.getByRole("img", { name: opponent }).first().click();
  await dialog.getByRole("button", { name: "View", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/**
 * HOW MANY ROWS A WINDOWED PICK LIST HOLDS, read off its height.
 *
 * A long pick list draws only the rows on screen, with spacers standing in
 * for the rest — so a row COUNT says nothing about how many fights it holds.
 * Its HEIGHT does: the spacers reserve every row's pitch, which is the whole
 * of their job. The pitch is an AVERAGE of the first rows (day headings included), so the
 * answer is close, not exact.
 */
export async function listedRows(scope: Page | Locator) {
  const first = scope.getByRole("menuitem").first();
  await expect(first).toBeVisible();
  const pitch = (await first.boundingBox())!.height;
  return (await scope.getByRole("menu").evaluate((el) => el.scrollHeight)) / pitch;
}
