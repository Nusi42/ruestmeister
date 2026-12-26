/**
 * THE SUBJECT BAR — the Optimizer says what it is
 * about from every tab, not just from Team setup.
 *
 * The screen has always had two subjects, a champion and a plan, and only
 * ever showed one of them: the team picker lived inside the Team setup tab,
 * so on the other seven tabs you were editing a team you could not see, could
 * not name, and could not put down. What this pins:
 *
 *  - the team picker is in the HEADER, reachable from any tab;
 *  - putting a STORED team down asks nothing (nothing is destroyed — the
 *    team stays saved; the house rule reserves confirms for real removals).
 *    It is done by narrowing the subject to one champion in the dialog's
 *    Champions tab: the header's own ✕ and the Team tab's "Single champion"
 *    row are both gone, because picking one champion
 *    is what that tab is for;
 *  - picking a team moves the champion to member 1 when the current one is
 *    not in it, and LEAVES HER ALONE when she is;
 *  - the tab survives leaving the page and coming back.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { acceptConfirm, confirmDialog } from "./confirm";
import {
  APPLY_PICKS,
  buildTeam,
  openSubject,
  pickOnlyChampion,
  pickTeamNamed,
  SUBJECT_BUTTON,
  subjectFrame,
} from "./picker";

/** A stored team of ONE champion — Athel (61), who is not the champion the
 *  page opens on (Kael, 60). That gap is the whole point of the follow rule. */
const TEAMS = {
  order: ["t1"],
  teams: {
    t1: {
      id: "t1",
      name: "CB team",
      color: null,
      entries: { "61": { heroId: 61, pieces: {} } },
      plan: null,
    },
  },
};

async function openOptimizer(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** NO TEAM IS UP. The three header buttons merged into one,
 *  and the merged control names what it is about: with a team it
 *  is the team's name, otherwise it is the champion — so "no team" reads as
 *  the absence of any team name rather than as any words saying so. A scratch
 *  below TWO members is this state too: one champion is not a team anywhere
 *  else on the page either. */
const noTeamUp = (page: Page) =>
  expect(subjectFrame(page).filter({ hasText: /CB team|Unnamed team|Hydra crew/ })).toHaveCount(0);

/** WHO THE SUBJECT IS, read off the control's PORTRAIT — the one place that
 *  answers it in both states. With a team up the button's words are the
 *  team's name and its place, and the members are the face strip beside
 *  them; with one champion the portrait is hers. The art carries the name
 *  either way, so this asks the art. */
const champButton = (page: Page, name: string) =>
  subjectFrame(page).getByRole("img", { name, exact: true });

test("the team picker is in the header, reachable without opening Team setup", async ({ page }) => {
  await openOptimizer(page);
  // Stats is the opening tab — and the picker is already there.
  await expect(page.getByRole("tab", { name: "Stats" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: SUBJECT_BUTTON })).toBeVisible();
  await noTeamUp(page);
});

test("picking a team the champion is NOT in moves her to member 1", async ({ page }) => {
  await openOptimizer(page);
  // Opens on Kael (60); the team holds only Athel (61).
  await expect(champButton(page, "Kael")).toBeVisible();

  await pickTeamNamed(page, /CB team/);

  // The champion followed — the tabs below are never about a stranger.
  await expect(champButton(page, "Athel")).toBeVisible();
});

test("a NAMED team's membership edit says it makes a new team", async ({ page }) => {
  await openOptimizer(page);
  // Pick the stored, NAMED team. A name is a promise, so editing who is in
  // it forks rather than rewriting it — and the press has to say so.
  await pickTeamNamed(page, /CB team/);

  const dialog = await openSubject(page, "Champions");
  // CB team holds ONE champion, so the dialog seeds on "One champion" (the mode is said, not counted). Editing its MEMBERSHIP
  // is the team question, so say so, then add Kael to the member it carries.
  await dialog.getByRole("button", { name: "A team" }).click();
  await dialog.getByText("Kael", { exact: false }).first().click();

  // The press says only WHAT IT DOES: ticked champions
  // become a team, so it MAKES something and reads "New" — never "OK", which
  // is the press for taking a thing that already exists. No count and no name
  // in the label: the list above already shows what is picked.
  await expect(dialog.getByRole("button", { name: "New", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "OK", exact: true })).toHaveCount(0);
});

test("leaving a stored team asks nothing, and keeps the champion", async ({ page }) => {
  await openOptimizer(page);
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  // The header's ✕ is gone; putting a team down is
  // narrowing the subject to ONE champion in the Champions tab, which is
  // what single-champion mode is now. The team holds only Athel, so she is
  // the one ticked — and the only one to untick.
  await pickOnlyChampion(page, "Athel");

  // Nothing is destroyed — the STORED team stays saved, it just stops being
  // what this screen is about — so nothing is confirmed…
  await expect(confirmDialog(page)).toHaveCount(0);
  // …the subject is back to the ad-hoc scratch…
  await noTeamUp(page);
  // …and the champion the team brought us to is still the one on screen.
  await expect(champButton(page, "Athel")).toBeVisible();
});

test("the tab survives leaving the Optimizer and coming back", async ({ page }) => {
  await openOptimizer(page);
  await page.getByRole("tab", { name: "Sets" }).click();
  await expect(page.getByRole("tab", { name: "Sets" })).toHaveAttribute("aria-selected", "true");

  // A sidebar switch UNMOUNTS the page.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  // Back on Sets, not reset to Stats — which is what made the page read as
  // having forgotten the team it was working on.
  await expect(page.getByRole("tab", { name: "Sets" })).toHaveAttribute("aria-selected", "true");
});

test("an ad-hoc draft never hides the way back to a single champion", async ({ page }) => {
  await openOptimizer(page);

  // Build a draft in the header's champion picker — ticking champions IS
  // building the team. TWO of them: one champion is not
  // a draft, it is single-champion mode, and the picker says so.
  await buildTeam(page, ["Kael", "Athel"]);

  // The header now names the draft — and the way back is still open
  // (with a draft on screen there was none). It is the
  // CHAMPIONS tab now: untick until one is left and
  // commit, which is what single-champion mode is.
  await expect(subjectFrame(page).filter({ hasText: "Unnamed team" })).toBeVisible();
  await pickOnlyChampion(page, "Athel");

  // Discarding a draft is a real removal, so it asks…
  await expect(confirmDialog(page)).toContainText("Delete the unnamed team?");
  await acceptConfirm(page, "Delete");
  // …and the subject is one champion again.
  await noTeamUp(page);
});

test("one champion is single-champion mode, not a one-member draft", async ({ page }) => {
  await openOptimizer(page);

  // Ticking ONE champion picks a subject; it does not build a team. Every
  // other part of the page agrees (the Team setup tab wakes at two), and
  // the subject picker used to be the one place that called her a draft.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByText("Athel", { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();

  await noTeamUp(page);
  await expect(champButton(page, "Athel")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Team" })).toBeDisabled();
});

test("a double click commits the TICKS as they stand, not the committed team", async ({ page }) => {
  await openOptimizer(page);

  // A two-champion draft.
  await buildTeam(page, ["Kael", "Athel"]);
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();

  // Reopen, untick BOTH members, then double-click one champion. The double
  // click is "tick her and apply" in one gesture, so it must carry the
  // unticks — it used to read the page's COMMITTED membership instead, so
  // the team came back whole with her added and the unticks were lost.
  const again = await openSubject(page, "Champions");
  await again.getByText("Kael", { exact: false }).first().click();
  await again.getByText("Athel", { exact: false }).first().click();
  await again.getByText("Athel", { exact: false }).first().dblclick();

  // The same question the Apply button asks for the same narrowing…
  await expect(confirmDialog(page)).toContainText("Delete the unnamed team?");
  await acceptConfirm(page, "Delete");
  // …and the same answer: one champion, and she is the one on screen.
  await noTeamUp(page);
  await expect(page.getByRole("tab", { name: "Team" })).toBeDisabled();
  await expect(champButton(page, "Athel")).toBeVisible();
});

test("a draft survives picking a saved team, and the picker offers the way back", async ({
  page,
}) => {
  await openOptimizer(page);

  // A two-champion draft…
  await buildTeam(page, ["Kael", "Athel"]);
  const draftButton = subjectFrame(page).filter({ hasText: "Unnamed team" });
  await expect(draftButton).toBeVisible();

  // …then a saved team on top of it. Picking never touches the draft, so
  // its row stays in the list — it used to vanish the moment a team was
  // picked, which read as the draft being gone.
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
  const teamTab = await openSubject(page, "Team");
  // The row is named "Unnamed team" and nothing more:
  // it is a full row now, with its members as faces, and the faces are what
  // say how many — a count in the label would be a number to keep in step.
  const draftRow = teamTab.getByRole("menuitem", { name: /Unnamed team/ });
  await expect(draftRow).toBeVisible();
  await expect(draftRow).not.toContainText("champions");
  // A double click: the list SELECTS on a single one and commits from the
  // footer's press, and the way back to the draft is
  // both halves in one gesture.
  await draftRow.dblclick();
  await expect(draftButton).toBeVisible();
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
});

test("one champion offers no team run, so no team of one can be stored", async ({ page }) => {
  await openOptimizer(page);

  // One ticked champion is single-champion mode. The run press used to be
  // gated on "the plan has ANY members", so it still offered "Optimize
  // team" here — and pressing it STORED a team holding one champion, which
  // the Teams page then showed as a team. A team
  // is two or more, so the press is about HER.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByText("Athel", { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();

  await expect(page.getByRole("tab", { name: "Team" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
});

test("the member chip bar needs two members: one champion draws none", async ({ page }) => {
  await openOptimizer(page);

  // Nobody picked yet — nothing to show.
  await expect(memberChips(page)).toHaveCount(0);

  // ONE champion is still no bar: a lone chip repeats
  // the name in the header right above it, and hopping between members and
  // dragging the running order both need somebody to hop to.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByText("Athel", { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();
  await expect(memberChips(page)).toHaveCount(0);

  // TWO is a team, and the bar is what moves between them. The dialog opens
  // on ONE CHAMPION over a lone champion, so a team
  // is asked for rather than counted into existence.
  await buildTeam(page, ["Athel", "Kael"]);
  await expect(memberChips(page)).toHaveCount(2);
});

test("the champion picker takes several champions at once", async ({ page }) => {
  await openOptimizer(page);

  // Say "A team", tick two, apply ONCE — the same gesture every other "add
  // champions to a team" surface uses (the Teams page, the pool exclusions).
  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "A team" }).click();
  await dialog.getByRole("button", { name: "Clear selection" }).click();
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByText("Athel", { exact: false }).first().click();
  // Ticked champions become a team, so the one press MAKES something: "New"
  // (no count, no name; the list above says what is
  // picked).
  await dialog.getByRole("button", { name: "New", exact: true }).click();

  // Both landed, and the dialog closed on the single apply.
  await expect(dialog).toHaveCount(0);
  await expect(subjectFrame(page).filter({ hasText: "Unnamed team" })).toBeVisible();
  // Two champions ARE a team, so the setup tab appears with them.
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
});

test("narrowing a draft back to one champion asks before discarding it", async ({ page }) => {
  await openOptimizer(page);

  // A two-champion draft…
  await buildTeam(page, ["Kael", "Athel"]);
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();

  // …then say ONE CHAMPION and commit her: the draft stops being a team at
  // all, which is going back to a single champion by the route the switch
  // now spells out, and it asks (it used to happen silently). Team mode cannot commit one,
  // so the mode IS the narrowing: it is no longer an untick the press
  // happens to accept.
  const again = await openSubject(page, "Champions");
  await again.getByRole("button", { name: "One champion" }).click();
  await again.getByText("Kael", { exact: false }).first().click();
  await again.getByRole("button", { name: APPLY_PICKS }).click();
  await expect(confirmDialog(page)).toContainText("Delete the unnamed team?");

  // Declining keeps the draft. (Cancel is pressed directly rather than via
  // `declineConfirm`: the champion picker BELOW the confirm offers a Cancel
  // of its own, so the helper's "the dialog is gone" check still finds one.)
  await confirmDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("Delete the unnamed team?")).toHaveCount(0);

  // The picker is still open on the ticks that were made — a declined
  // discard is not a reason to close it. Leave it, and the draft is intact.
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
});

/**
 * THE TEAM BAR is where a team is arranged: the chips
 * are the running order, left to right, and a right-click on one reaches
 * the gestures a drag cannot spell — move one place, pick the config this
 * member runs with, and take her out.
 */

/** Every team-bar member chip, left to right. A chip is a toggle button, which
 *  is what tells it apart from the HEADER's champion button (a plain one). */
const memberChips = (page: Page) =>
  page.locator("button[aria-pressed]").filter({ hasText: /^(Athel|Kael)$/ });

/** One chip, by the champion's name. */
function memberChip(page: Page, name: string) {
  return memberChips(page).filter({ hasText: new RegExp(`^${name}$`) });
}

/** Build an ad-hoc team of two through the subject dialog's Champions tab.
 *
 *  The running order is the ORDER THE TABLE SHOWS, not the order the ticks
 *  were made ("tick several and they are the plan, in the order the table
 *  shows") — the table sorts by name, so this team is Athel then Kael
 *  whichever way round they are ticked. Every order assertion below reads
 *  that way round. */
async function twoChampionTeam(page: Page) {
  await buildTeam(page, ["Kael", "Athel"]);
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
  await expect(memberChips(page).first()).toHaveText("Athel");
}

test("a member chip right-clicks into its own menu", async ({ page }) => {
  await openOptimizer(page);
  await twoChampionTeam(page);

  await memberChip(page, "Athel").click({ button: "right" });

  // The order gestures, and the one a chip cannot show: what she runs with.
  // "This team's settings" is the default — the team's own copy of her setup,
  // which is what a team holds now rather than a live read of her document
  // (see `team-own-settings.spec.ts`).
  await expect(page.getByRole("menuitem", { name: /Move left/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Move right/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /This team's settings/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Remove from the team/ })).toBeVisible();

  // First in line cannot move further left — the end of the list is stated,
  // never silently inert.
  await expect(page.getByRole("menuitem", { name: /Move left/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("Move right reorders the team, and the order is who picks gear first", async ({ page }) => {
  await openOptimizer(page);
  await twoChampionTeam(page);

  await memberChip(page, "Athel").click({ button: "right" });
  await page.getByRole("menuitem", { name: /Move right/ }).click();

  // The swap is readable on the bar itself: Athel started first and now
  // stands second.
  await expect(memberChips(page).nth(0)).toHaveText("Kael");
  await expect(memberChips(page).nth(1)).toHaveText("Athel");
});

test("taking out the second-to-last champion goes back to a single champion", async ({ page }) => {
  await openOptimizer(page);
  await twoChampionTeam(page);

  await memberChip(page, "Athel").click({ button: "right" });
  // The menu says what is about to happen before it happens.
  await expect(page.getByRole("menuitem", { name: /Only two are left/ })).toBeVisible();
  await page.getByRole("menuitem", { name: /Remove from the team/ }).click();

  // Dropping below two champions destroys the draft, so it asks the same way
  // narrowing it to one in the Champions tab does…
  await expect(confirmDialog(page)).toContainText("Delete the unnamed team?");
  await acceptConfirm(page, "Delete");

  // …and the team, and its tab, are gone.
  await expect(page.getByRole("tab", { name: "Team" })).toBeDisabled();
});

test("clicking a member chip makes the page about that champion", async ({ page }) => {
  await openOptimizer(page);
  await twoChampionTeam(page);

  // Regression: making the chips draggable wrapped
  // each one in an element carrying dnd-kit's a11y attributes, which turned
  // the wrapper into a `role="button"` of its own and swallowed the click
  // meant for the chip. The drag listeners stay; the attributes do not.
  await page.getByRole("tab", { name: "Sets" }).click();
  await memberChip(page, "Athel").click();

  // The header's champion button now names her — the chips NAVIGATE.
  await expect(page.getByRole("button", { name: /Athel/ }).first()).toBeVisible();
  await expect(memberChip(page, "Athel")).toHaveAttribute("aria-pressed", "true");
});

test("clicking a team member in the picker selects her on the page too", async ({ page }) => {
  await openOptimizer(page);
  await twoChampionTeam(page);

  // The Team-setup tab lights no chip (it is about the team, not a member),
  // so the bar only answers this question from another tab.
  await page.getByRole("tab", { name: "Stats" }).click();
  // The team is Athel then Kael (the table's order), and the page is on the
  // first one ADDED — which is that same first row. Open the picker again and
  // click the OTHER member's row: she is already a member, so the tick coming
  // OFF is beside the point, the click is pointing at a champion the page can
  // already show.
  await expect(memberChip(page, "Athel")).toHaveAttribute("aria-pressed", "true");
  const dialog = await openSubject(page, "Champions");
  await dialog.getByText("Kael", { exact: false }).first().click();

  // The dialog marks no subject row of its own any more (the ticks are the only chosen-ness in that list), so the
  // pointing is read off the page it moved — once the dialog is out of the
  // way. Her tick went OFF on that first click, which is the point: the
  // pointing is followed either way the tick goes, so putting it back and
  // applying ADDS nobody, and the champion last pointed at is the one the
  // press leaves on screen.
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();
  await expect(dialog).toHaveCount(0);
  await expect(memberChip(page, "Kael")).toHaveAttribute("aria-pressed", "true");
});

test("a member's right-click menu in the picker leaves the page where it is", async ({ page }) => {
  await openOptimizer(page);
  await twoChampionTeam(page);
  await page.getByRole("tab", { name: "Stats" }).click();
  await expect(memberChip(page, "Athel")).toHaveAttribute("aria-pressed", "true");

  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "One champion" }).click();
  await dialog.getByText("Kael", { exact: false }).first().click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(memberChip(page, "Athel")).toHaveAttribute("aria-pressed", "true");
});

test("clicking a NON-member in the picker leaves the page where it is", async ({ page }) => {
  await openOptimizer(page);
  await twoChampionTeam(page);
  await page.getByRole("tab", { name: "Stats" }).click();

  // Take Kael out, so the team is Athel alone and Kael is a stranger to it.
  // She is member TWO now (the running order is the table's, and it sorts by
  // name), which changes nothing about the gesture: the chip is hers.
  await memberChip(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: /Remove from the team/ }).click();
  await acceptConfirm(page, "Delete");

  // Ticking somebody the team has never heard of is building MEMBERSHIP, and
  // the Apply is what commits it — following the click before that would put
  // the tabs on a champion the team does not carry.
  //
  // This reopen is also what caught the picker remembering its ticks:
  // the dialog draws its roster as a `page` inside its own
  // frame, and the retained-tick key was gated on that variant rather than
  // on the SURFACE — so the picker came back holding the membership as it
  // stood before the removal above, and this click unticked a champion
  // instead of ticking her.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByText("Kael", { exact: false }).first().click();
  // LEAVE without committing. The dialog no longer marks the page's subject
  // inside itself (only the ticks say anything
  // there), so the page is the one that answers this, and the page is only
  // readable once the modal is out of its a11y tree. Cancelling throws the
  // tick away, which is exactly the state the assertion wants: if the click
  // had moved the subject, it would have moved it for good.
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(champButton(page, "Athel")).toBeVisible();

  // And on Apply she is an ADDITION, so she takes the screen by the older
  // rule — the new one only speaks when nothing was added. The subject is
  // one champion, so the dialog seeds on ONE CHAMPION;
  // adding somebody to her is the team question, and it is
  // said rather than inferred from a second tick.
  const again = await openSubject(page, "Champions");
  await again.getByRole("button", { name: "A team" }).click();
  await again.getByText("Kael", { exact: false }).first().click();
  await again.getByRole("button", { name: APPLY_PICKS }).click();
  await expect(again).toHaveCount(0);
  await expect(memberChip(page, "Kael")).toHaveAttribute("aria-pressed", "true");
});

test("the discard question offers keeping the team instead", async ({ page }) => {
  await openOptimizer(page);
  await twoChampionTeam(page);

  // Going back to a single champion asks — and the question has THREE
  // answers: most drafts are about to be thrown away
  // for want of a name, not for want of wanting them. The way back is the
  // Champions tab now: untick down to one and commit.
  await pickOnlyChampion(page, "Athel");
  await expect(confirmDialog(page)).toContainText("Delete the unnamed team?");

  await confirmDialog(page).getByRole("button", { name: "Save as team…" }).click();

  // The naming dialog takes over, and keeping it makes it the subject.
  await page.getByLabel("Team name").fill("Hydra crew");
  await page.getByRole("button", { name: "Save team" }).click();
  // A DECLINED discard leaves the picker open (see the narrowing spec
  // above), and answering with the third answer is a decline — so the
  // subject dialog is still up, over the header this reads. Leave it: the
  // draft was saved, not narrowed, so there is nothing left to commit.
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(subjectFrame(page).filter({ hasText: "Hydra crew" })).toBeVisible();
  // The champions came with it — a saved team, not an emptied one.
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
});

test("one champion applied from no team is no team: her cards wear no team link", async ({
  page,
}) => {
  await openOptimizer(page);
  // No team up, one tick, Apply: the draft used to keep her as its ONLY
  // member, so the Gear pool, Enemy and Aura cards took the draft's copies
  // and wore its link.
  await pickOnlyChampion(page, "Athel");
  await noTeamUp(page);
  await expect(champButton(page, "Athel")).toBeVisible();

  // The Gear pool card is on Slots & Glyphs; its link would ride its header.
  await page.getByRole("tab", { name: "Slots & Glyphs", exact: true }).click();
  await expect(page.getByText("Gear pool", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: /(Link|Unlink) .* (to|from) the team/ }),
  ).toHaveCount(0);
});
