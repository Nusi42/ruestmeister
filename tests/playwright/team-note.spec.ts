/**
 * A TEAM'S NOTE: words of the user's own,
 * kept with the team.
 *
 * - It lives on the Team tab: a slim "Add a note" while there is none, which
 *   pushes nothing beside the team's cards to a new row, and a card once
 *   there is one. Edited in place: Enter is a new line, Ctrl+Enter saves,
 *   Esc cancels, saving it empty removes it. The ⋯ menu's row opens the same
 *   editor.
 * - It is a label, like the name: a LOCKED team may still change it.
 * - An unnamed team takes none: the app clears those away, note and all.
 * - The team filters match it, and the group's name too.
 * - It travels: an exported team file carries it, and importing that file
 *   lands a team with the same note.
 * - The agent's teams.list carries the whole note.
 */
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { expect, test, type Page } from "./fixtures";
import { openSubject } from "./picker";
import {
  DEFAULT_RESPONSES,
  emitTauriEvent,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const KAEL_ID = 60;
const NOTE = "Needs 220 SPD.\nUse on Hard only.";
const SAVED_TO = "D:\\Shared\\Noted.team.json";
const PICKED = "D:\\Shared\\Noted.team.json";

type WrittenTeams = { order: string[]; teams: Record<string, { name: string; note?: string }> };

async function lastSavedTeams(page: Page): Promise<WrittenTeams | undefined> {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  return calls.at(-1)?.args?.teams as WrittenTeams | undefined;
}

async function openTeams(page: Page, name: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText(name).first()).toBeVisible();
}

async function openTeamMenu(page: Page) {
  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
}

const addNote = (page: Page) => page.getByRole("button", { name: "Add a note", exact: true });
const noteField = (page: Page) => page.getByRole("textbox", { name: "Note", exact: true });

test("an empty note is one slim press that pushes the battle goal nowhere", async ({ page }) => {
  await mockTauri(page, {
    overrides: { store_get: storeWithTeams({ t1: teamOf([KAEL_ID], { name: "Noted" }) }) },
  });
  await openTeams(page, "Noted");

  const press = (await addNote(page).boundingBox())!;
  const team = (await page.getByText("Team", { exact: true }).last().boundingBox())!;
  const goal = (await page.getByText("Battle goal", { exact: true }).boundingBox())!;
  // One button's height, under the team's cards.
  expect(press.height).toBeLessThanOrEqual(40);
  expect(press.y).toBeGreaterThan(team.y);
  // The battle goal still stands beside the team, on its row.
  expect(Math.abs(goal.y - team.y)).toBeLessThan(2);
});

test("a locked team's note is written, edited, cancelled and removed in place", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams({ t1: teamOf([KAEL_ID], { name: "Noted", locked: true }) }),
    },
  });
  await openTeams(page, "Noted");

  // Enter is a new line; Ctrl+Enter saves, trimmed, on the locked team.
  await addNote(page).click();
  await expect(noteField(page)).toBeFocused();
  await noteField(page).pressSequentially("  Needs 220 SPD.");
  await noteField(page).press("Enter");
  await noteField(page).pressSequentially("Use on Hard only.  ");
  await noteField(page).press("Control+Enter");
  await expect.poll(async () => (await lastSavedTeams(page))?.teams.t1?.note).toBe(NOTE);
  await expect(page.getByTestId("team-note")).toHaveText(NOTE);
  await expect(addNote(page)).toHaveCount(0);

  // The rail row's hover reads it, line breaks kept.
  await page.locator('[role="button"]').filter({ hasText: "Noted" }).first().hover();
  await expect(page.getByTestId("team-note-hover")).toHaveText(NOTE);
  await page.mouse.move(0, 0);

  // Esc cancels: the note stays as it was.
  const saves = async () =>
    (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").length;
  const before = await saves();
  await page.getByRole("button", { name: "Edit the note" }).click();
  await expect(noteField(page)).toHaveValue(NOTE);
  await noteField(page).fill("something else");
  await noteField(page).press("Escape");
  await expect(page.getByTestId("team-note")).toHaveText(NOTE);
  expect(await saves()).toBe(before);

  // The menu row opens the same editor, from another tab too; saved empty,
  // the note goes — stored as no note at all, not as "".
  await page.getByRole("tab", { name: "Gear" }).click();
  await openTeamMenu(page);
  await page.getByRole("menuitem", { name: "Edit note…" }).click();
  await expect(noteField(page)).toBeFocused();
  await noteField(page).fill("   ");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () => Object.keys((await lastSavedTeams(page))?.teams.t1 ?? { note: 1 }))
    .not.toContain("note");
  await expect(addNote(page)).toBeVisible();
});

test("an unnamed team takes no note until it has a name", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams({
        u1: teamOf([KAEL_ID], { name: "Arena · 08/27", unnamed: true }),
      }),
    },
  });
  await openTeams(page, "Arena · 08/27");
  await page.getByText("Arena · 08/27").first().click();

  await expect(addNote(page)).toBeDisabled();
  await addNote(page).locator("..").hover();
  await expect(page.getByRole("tooltip")).toContainText("Name the team first.");
  await page.mouse.move(0, 0);
  await openTeamMenu(page);
  await expect(page.getByRole("menuitem", { name: /Edit note…/ })).toBeDisabled();
});

test("the team filters match a note's words and a group's name", async ({ page }) => {
  const store = storeWithTeams({
    t1: teamOf([KAEL_ID], { name: "Arena core", note: "Swap in Fire Knight" }),
    t2: teamOf([KAEL_ID], { name: "Spider farm", group: "g1" }),
    t3: teamOf([KAEL_ID], { name: "Spare" }),
  });
  await mockTauri(page, {
    overrides: {
      store_get: { ...store, teams: { ...store.teams, groups: [{ id: "g1", name: "Dungeons" }] } },
    },
  });
  await openTeams(page, "Arena core");

  const rail = page.getByPlaceholder("Filter teams or champions…");
  const rows = page.locator('[role="button"]').filter({ hasText: /Arena core|Spider farm|Spare/ });
  await rail.fill("fire knight");
  await expect(rows.filter({ hasText: "Arena core" })).toHaveCount(1);
  await expect(rows.filter({ hasText: /Spider farm|Spare/ })).toHaveCount(0);
  await rail.fill("dungeon");
  await expect(rows.filter({ hasText: "Spider farm" })).toHaveCount(1);
  await expect(rows.filter({ hasText: /Arena core|Spare/ })).toHaveCount(0);
  await rail.fill("");

  // A team picker: the Optimizer's subject list.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  const dialog = await openSubject(page, "Team");
  await dialog.getByPlaceholder("Filter teams").fill("knight");
  await expect(dialog.getByRole("menuitem").filter({ hasText: "Arena core" })).toHaveCount(1);
  await expect(dialog.getByRole("menuitem").filter({ hasText: /Spider farm|Spare/ })).toHaveCount(
    0,
  );
  await dialog.getByPlaceholder("Filter teams").fill("dungeons");
  await expect(dialog.getByRole("menuitem").filter({ hasText: "Spider farm" })).toHaveCount(1);
  await expect(dialog.getByRole("menuitem").filter({ hasText: /Arena core|Spare/ })).toHaveCount(0);
});

test("the team filters also find a team by a champion in it", async ({ page }) => {
  // Kael (60) and Athel (61) are the fixture's roster.
  const store = storeWithTeams({
    t1: teamOf([KAEL_ID], { name: "Arena core" }),
    t2: teamOf([61], { name: "Spider farm" }),
  });
  await mockTauri(page, { overrides: { store_get: store } });
  await openTeams(page, "Arena core");

  const rail = page.getByPlaceholder("Filter teams or champions…");
  const rows = page.locator('[role="button"]').filter({ hasText: /Arena core|Spider farm/ });
  await rail.fill("kael");
  await expect(rows.filter({ hasText: "Arena core" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Spider farm" })).toHaveCount(0);
  await rail.fill("athel");
  await expect(rows.filter({ hasText: "Spider farm" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Arena core" })).toHaveCount(0);
  await rail.fill("");

  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  const dialog = await openSubject(page, "Team");
  await dialog.getByPlaceholder("Filter teams or champions").fill("athel");
  await expect(dialog.getByRole("menuitem").filter({ hasText: "Spider farm" })).toHaveCount(1);
  await expect(dialog.getByRole("menuitem").filter({ hasText: "Arena core" })).toHaveCount(0);
});

test("the agent's team list carries each team's whole note", async ({ page }) => {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...base,
        agent: { ...(base.agent as object), enabled: true, token: "0".repeat(32) },
      },
      store_get: storeWithTeams({
        t1: teamOf([KAEL_ID], { name: "Noted", note: NOTE }),
        t2: teamOf([KAEL_ID], { name: "Plain" }),
      }),
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 1,
    method: "tools/call",
    params: { name: "teams.list", arguments: {} },
    elicit: false,
  });
  const reply = async () => (await readInvokeLog(page)).find((c) => c.command === "agent_reply");
  await expect.poll(reply).toBeTruthy();
  const text = ((await reply())!.args.result as { content: { text: string }[] }).content[0].text;
  const lines = text.split("\n");
  expect(lines[0]).toBe("id|name|members|place|locked|group|note");
  expect(lines.find((l) => l.startsWith("t1|"))!.endsWith(`|${JSON.stringify(NOTE)}`)).toBe(true);
  expect(lines.find((l) => l.startsWith("t2|"))!.endsWith("|")).toBe(true);
});

test("a team's note goes out in its file and comes back with it", async ({ page, context }) => {
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams({ t1: teamOf([KAEL_ID], { name: "Noted", note: NOTE }) }),
      pick_save_path: SAVED_TO,
    },
  });
  await openTeams(page, "Noted");
  await openTeamMenu(page);
  await page.getByRole("menuitem", { name: "Export to file…" }).click();

  const exported = async () => (await readInvokeLog(page)).find((c) => c.command === "team_export");
  await expect.poll(exported).toBeTruthy();
  const sent = (await exported())?.args?.team as Record<string, unknown>;
  expect(sent.note).toBe(NOTE);

  // The same file, read back on an account with no teams yet.
  const file = DEFAULT_RESPONSES.team_import as Record<string, unknown>;
  const other = await context.newPage();
  await mockTauri(other, {
    overrides: {
      store_get: storeWithTeams({}),
      pick_path: PICKED,
      team_import: { ...file, name: "Noted", team: sent },
    },
  });
  await other.goto("/");
  await other.getByRole("button", { name: "Teams" }).click();
  await other.getByRole("button", { name: "New", exact: true }).click();
  await other.getByRole("menuitem", { name: /Import from file/i }).click();

  await expect.poll(async () => (await lastSavedTeams(other))?.order.length).toBe(1);
  const teams = (await lastSavedTeams(other))!;
  expect(teams.teams[teams.order[0]]).toMatchObject({ name: "Noted", note: NOTE });
});
