/**
 * TEAM GROUPS — the headings teams are filed under.
 *
 * A user with a dozen teams had one flat rail and no way to arrange it. What
 * this pins:
 *
 *  - groups are OPT-IN: with none made, the rail draws no headings at all,
 *    which is the flat list it has always been (the unnamed drafts keep their
 *    own heading — they have always had one);
 *  - a group can be made, renamed and deleted, and deleting one KEEPS its
 *    teams (they fall back to Ungrouped) — which is why the ask says so;
 *  - a team is filed by the ⋯ menu, and by the DRAG the menu stands beside:
 *    a team onto a heading, and a heading onto another heading to reorder
 *    the groups (`pointerDrag` in `./drag.ts` is the gesture);
 *  - the headings reach every list of teams, not just the rail — the
 *    Optimizer's subject picker is the one this checks, because that is where
 *    a mis-grouped list would be read most often;
 *  - and the page OPENS on the team at the top of that grouped rail, which
 *    filing a team can change;
 *  - a heading collapses and expands its group, Ctrl-click does every
 *    heading, and the state is stored with the groups.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { pointerDrag } from "./drag";
import { DEFAULT_RESPONSES, learns, mockTauri, readInvokeLog } from "./tauri-mock";
import { openSubject } from "./picker";

/** Two NAMED teams, so there is something to file. */
function dump() {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    ui: { lastChampionId: 60 },
    teams: {
      order: ["t1", "t2"],
      teams: {
        t1: { name: "Siege crew", unnamed: false, color: "#4dd0c0", entries: {}, plan: null },
        t2: { name: "CB crew", unnamed: false, color: "#c04dd0", entries: {}, plan: null },
      },
    },
  };
}

async function openTeams(page: Page, store: ReturnType<typeof dump> = dump()) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: learns(store) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("Siege crew").first()).toBeVisible();
}

/** A team's row in the rail. */
const railTeam = (page: Page, name: string) =>
  page.getByRole("button").filter({ hasText: new RegExp(`^${name}`) });

/** Makes a group through the rail's button and its naming dialog. */
/** Files a team through its menu's "Move to group" submenu. */
async function fileTeam(page: Page, team: string, group: string) {
  await railTeam(page, team).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to group" }).click();
  await page.getByRole("menuitem", { name: group, exact: true }).click();
}

async function makeGroup(page: Page, name: string) {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  await page.getByLabel("Group name").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  // The New menu fades out after its row is picked; its backdrop would
  // swallow the next pointer press (a drag), so the helper waits it out.
  await expect(page.locator(".MuiMenu-root")).toHaveCount(0);
}

test("a new group opens already named; the die rerolls it and the ✕ empties it", async ({
  page,
}) => {
  // An empty field is a dead Save and a chore before the thing exists:
  // the dialog opens with a suggestion, so Save is live.
  await openTeams(page);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  const field = page.getByLabel("Group name");
  const save = page.getByRole("button", { name: "Save", exact: true });
  const first = await field.inputValue();
  expect(first).not.toBe("");
  await expect(save).toBeEnabled();
  // Focused with the suggestion selected: typing
  // replaces it outright.
  await expect(field).toBeFocused();
  await page.keyboard.type("Mine");
  await expect(field).toHaveValue("Mine");

  await page.getByRole("button", { name: "Suggest another name" }).click();
  await expect(field).not.toHaveValue("Mine");
  await expect(save).toBeEnabled();

  await page.getByRole("button", { name: "Clear the name" }).click();
  await expect(field).toHaveValue("");
  await expect(save).toBeDisabled();
});

test("with no groups made, the rail draws no headings", async ({ page }) => {
  await openTeams(page);
  // Neither a user heading nor the built-in "Ungrouped" one: an account that
  // never made a group must look exactly as it always did.
  await expect(page.getByText("Ungrouped")).toHaveCount(0);
  await expect(railTeam(page, "Siege crew")).toBeVisible();
  await expect(railTeam(page, "CB crew")).toBeVisible();
});

test("a group is made, and the teams not in it read as Ungrouped", async ({ page }) => {
  await openTeams(page);
  // Not "Arena": the Plays at card on this page carries a kind toggle of that
  // name, and the heading is found by its text.
  await makeGroup(page, "Weekend");

  // The heading exists — and so does the built-in one, because there is now
  // something to be ungrouped FROM.
  await expect(page.getByText("Weekend", { exact: true })).toBeVisible();
  await expect(page.getByText("Ungrouped")).toBeVisible();
  // A group with nothing in it says what it is for rather than reading
  // as broken.
  await expect(page.getByText("Drag a team here.")).toBeVisible();
});

test("a team is filed through its menu, and the group then holds it", async ({ page }) => {
  await openTeams(page);
  await makeGroup(page, "Weekend");

  // The ⋯ menu's "Move to group" submenu offers every group plus Ungrouped —
  // filing by menu is the gesture that can be SEEN, beside the drag.
  await fileTeam(page, "Siege crew", "Weekend");

  // Filed: it is no longer the empty group it was.
  await expect(page.getByText("Drag a team here.")).toHaveCount(0);
});

test("a team dragged onto a heading is filed there", async ({ page }) => {
  await openTeams(page);
  await makeGroup(page, "Weekend");
  await expect(page.getByText("Drag a team here.")).toBeVisible();

  // The heading is the group's drop zone: the row lands at the end of it.
  await pointerDrag(page, railTeam(page, "Siege crew"), page.getByText("Weekend", { exact: true }));

  // Filed: the group is no longer empty, and the rail draws the team under
  // its heading — above the Ungrouped one, which now holds the other team.
  await expect(page.getByText("Drag a team here.")).toHaveCount(0);
  const rows = page.locator('[role="button"]').filter({ hasText: /crew/ });
  await expect(rows.first()).toContainText("Siege crew");
  await expect(page.getByText("Ungrouped")).toBeVisible();
});

test("a team pulled up onto the next heading lands at the end of the group above", async ({
  page,
}) => {
  // The end of a group could not be reached from
  // below. Pulled up, the preview opens the gap ABOVE a heading, so that is
  // where the team lands — not at the top of the heading's own group.
  const store = dump();
  store.teams = {
    order: ["t1", "t2", "t3", "t4"],
    groups: [{ id: "g1", name: "Weekend" }],
    teams: {
      t1: { ...store.teams.teams.t1, group: "g1" },
      t2: { ...store.teams.teams.t2, group: "g1" },
      t3: { name: "Hydra crew", unnamed: false, color: "#d0c04d", entries: {}, plan: null },
      t4: { name: "Dragon crew", unnamed: false, color: "#4d6fd0", entries: {}, plan: null },
    },
  } as typeof store.teams;
  await openTeams(page, store);

  await pointerDrag(
    page,
    railTeam(page, "Dragon crew"),
    page.getByText("Ungrouped", { exact: true }),
  );

  // The last row of Weekend now, above the Ungrouped heading — and Hydra
  // crew stays alone under it.
  const rows = page.locator('[role="button"]').filter({ hasText: /crew/ });
  await expect(rows).toHaveText([/^Siege crew/, /^CB crew/, /^Dragon crew/, /^Hydra crew/]);
  const heading = await page.getByText("Ungrouped", { exact: true }).boundingBox();
  const dragon = await railTeam(page, "Dragon crew").boundingBox();
  const hydra = await railTeam(page, "Hydra crew").boundingBox();
  expect(dragon!.y).toBeLessThan(heading!.y);
  expect(hydra!.y).toBeGreaterThan(heading!.y);
});

test("a heading dragged onto another heading takes its place", async ({ page }) => {
  await openTeams(page);
  await makeGroup(page, "Weekend");
  await makeGroup(page, "Daily");
  const heads = () => page.getByText(/^(Weekend|Daily)$/);
  // Made in that order, drawn in that order.
  await expect(heads()).toHaveText(["Weekend", "Daily"]);

  // The heading is its own drag handle: dropped on the other heading, the
  // groups swap places.
  await pointerDrag(page, heads().nth(1), heads().nth(0));
  await expect(heads()).toHaveText(["Daily", "Weekend"]);
});

test("deleting a group keeps its teams", async ({ page }) => {
  await openTeams(page);
  await makeGroup(page, "Weekend");
  await fileTeam(page, "Siege crew", "Weekend");

  // The heading's own menu, and the ask that promises the teams survive.
  await page.locator('[data-row-menu="Group"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Delete group" }).click();
  await expect(page.getByText("Its teams move to “Ungrouped”.")).toBeVisible();
  await acceptConfirm(page, "Delete");

  // The group is gone and the team is not.
  await expect(page.getByText("Weekend", { exact: true })).toHaveCount(0);
  await expect(railTeam(page, "Siege crew")).toBeVisible();
  // Back to no groups at all, so the headings go with them.
  await expect(page.getByText("Ungrouped")).toHaveCount(0);
});

test("a group's heading carries its own menu, and the ⋯ press is not a drag", async ({ page }) => {
  await openTeams(page);
  await makeGroup(page, "Weekend");

  // The heading is the group's DRAG HANDLE as well as a drop zone, so the
  // press on its ⋯ must not be read as the start of a reorder — the button
  // stops the pointer before the handle sees it.
  await page.locator('[data-row-menu="Group"]').getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Rename group…" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete group" })).toBeVisible();

  // …and renaming goes through the same one dialog making it did.
  await page.getByRole("menuitem", { name: "Rename group…" }).click();
  await page.getByLabel("Group name").fill("Arena 2");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Arena 2")).toBeVisible();
});

test("the built-in headings offer no edit verbs", async ({ page }) => {
  await openTeams(page);
  await makeGroup(page, "Weekend");

  // Ungrouped and the unnamed tail are not things a user made: their place is
  // what they mean, so there is nothing to rename, delete or drag. Exactly
  // ONE ⋯ shows — the group's.
  await expect(
    page.locator('[data-row-menu="Group"]').getByRole("button", { name: "More" }),
  ).toHaveCount(1);
});

test("the Optimizer's team picker carries the same headings", async ({ page }) => {
  await openTeams(page);
  await makeGroup(page, "Weekend");
  await fileTeam(page, "Siege crew", "Weekend");

  // A group made on the Teams page heads the list wherever teams are
  // listed — one grouping, not one per screen.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // The team list is the subject dialog's Team tab now —
  // the same rows, behind one door instead of three.
  const dialog = await openSubject(page, "Team");
  await expect(dialog.getByText("Weekend", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Ungrouped")).toBeVisible();
});

test("the page opens on the team at the top of the rail, grouping and all", async ({ page }) => {
  await openTeams(page);

  // Flat rail: the top team is the first in storage order, and it is the one
  // the detail pane shows — the rail row carries the selected mark, and the
  // name appears twice (the rail row and the detail's own heading).
  await expect(railTeam(page, "Siege crew")).toHaveClass(/Mui-selected/);
  await expect(page.getByText("Siege crew")).toHaveCount(2);

  // File the SECOND team into a group. A group heads the rail, so CB crew is
  // now drawn at the top while storage order still starts with Siege crew —
  // the two disagree, which is exactly the case that opened the page on a
  // team that was not the one at the top.
  await makeGroup(page, "Weekend");
  await fileTeam(page, "CB crew", "Weekend");

  // Come back to the page fresh, so nothing is picked.
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByRole("button", { name: "Teams", exact: true }).click();

  // The rail's first team is the grouped one, and it is what the page shows.
  const rows = page.locator('[role="button"]').filter({ hasText: /crew/ });
  await expect(rows.first()).toContainText("CB crew");
  await expect(railTeam(page, "CB crew")).toHaveClass(/Mui-selected/);
  await expect(railTeam(page, "Siege crew")).not.toHaveClass(/Mui-selected/);
});

test("a heading collapses its group, Ctrl-click does all, and the rail keeps it", async ({
  page,
}) => {
  await openTeams(page);
  await makeGroup(page, "Weekend");
  await fileTeam(page, "Siege crew", "Weekend");
  await expect(page.getByText("Drag a team here.")).toHaveCount(0);

  const lastFolded = async () => {
    const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
    return (writes[writes.length - 1]?.args.teams as { folded?: string[] } | undefined)?.folded;
  };
  // The first chevron is Weekend's: the user's groups come first.
  await page.getByRole("button", { name: "Collapse this one" }).first().click();
  await expect(railTeam(page, "Siege crew")).toHaveCount(0);
  await expect(railTeam(page, "CB crew")).toBeVisible();
  await expect.poll(lastFolded).toHaveLength(1);

  // Ctrl-click on Ungrouped's chevron collapses every heading.
  await page
    .getByRole("button", { name: "Collapse this one" })
    .first()
    .click({
      modifiers: ["Control"],
    });
  await expect(railTeam(page, "CB crew")).toHaveCount(0);
  // Every heading the rail shows: Weekend and Ungrouped (no drafts here).
  await expect.poll(lastFolded).toHaveLength(2);

  // And Ctrl-click on a collapsed one expands them all again.
  await page
    .getByRole("button", { name: "Expand this one" })
    .first()
    .click({
      modifiers: ["Control"],
    });
  await expect(railTeam(page, "Siege crew")).toBeVisible();
  await expect(railTeam(page, "CB crew")).toBeVisible();
  await expect.poll(lastFolded).toHaveLength(0);

  // The heading's NAME folds too, not only its chevron.
  await page.getByText("Weekend", { exact: true }).first().click();
  await expect(railTeam(page, "Siege crew")).toHaveCount(0);
  await page.getByText("Weekend", { exact: true }).first().click();
  await expect(railTeam(page, "Siege crew")).toBeVisible();
});

test("a new team picks its group under its name, starting on no group", async ({ page }) => {
  // The group is set where the team is named, not on
  // the Teams page afterwards; the picker starts on no group every time.
  await openTeams(page);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "New team" }).click();
  // No group made yet: nothing to pick, so no picker.
  await expect(page.getByRole("dialog").getByLabel("Group", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();

  await makeGroup(page, "Weekend");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "New team" }).click();
  const dialog = page.getByRole("dialog");
  const picker = dialog.getByLabel("Group", { exact: true });
  await expect(picker).toHaveText("No group");
  await picker.click();
  await page.getByRole("option", { name: "Weekend" }).click();
  await dialog.getByLabel("Team name", { exact: true }).fill("Doom crew");
  await dialog.getByRole("button", { name: "Create" }).click();

  const lastTeams = async () => {
    const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
    return writes[writes.length - 1]?.args.teams as
      | {
          groups: { id: string; name: string }[];
          teams: Record<string, { name: string; group: string | null }>;
        }
      | undefined;
  };
  await expect
    .poll(async () => {
      const t = await lastTeams();
      const weekend = t?.groups.find((g) => g.name === "Weekend")?.id;
      return Object.values(t?.teams ?? {}).find((x) => x.name === "Doom crew")?.group === weekend;
    })
    .toBe(true);
});
