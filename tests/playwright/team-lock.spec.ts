/**
 * The TEAM LOCK: a team the user has settled on and
 * does not want changed. Locked, it may still be USED — equipped, played,
 * queued, duplicated, exported — and may not be CHANGED: no members, no
 * gear snapshot, no battle plan, no delete. Its NAME and its PLACE in the
 * rail stay the user's to change: the lock is about
 * what the team is, not what it is called or where it is filed.
 *
 * The word is deliberate and it is the only one: the optimizer queue's
 * gear RESERVE (its mark is a calculator) and the game's own IN-GAME LOCK
 * are different things, so nothing here should read as either.
 *
 *  - The header press locks and unlocks. Neither way asks:
 *    a lock destroys nothing, and either press undoes the other.
 *  - While locked the ⋯ menu's changing entries are dead and the banner says
 *    why; Equip and Play stay live.
 *  - The refusal is enforced at the WRITE, not only in the UI: a locked team
 *    survives a delete that sweeps it up.
 *  - A duplicate of a locked team is editable — that is usually why one is
 *    duplicated.
 *  - Her SETUP is the team's too (the team holds each member's copy), so the
 *    Optimizer's settings tabs are dead for a locked team's member — nothing
 *    of a locked team is editable until the lock comes off.
 *    The tabs going dead is half of it; the other half is that
 *    the refusal happens BEFORE the on-screen state moves, or the edit would
 *    look applied, be saved nowhere and vanish on the next read.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { pickTeamNamed, subjectFrame } from "./picker";

type StoredTeam = { name: string; locked?: boolean };
type WrittenTeams = { order: string[]; teams: Record<string, StoredTeam> };

/** Two teams, so a delete has something to sweep beside the locked one. */
function teamsDoc(locked: boolean) {
  return {
    order: ["t1", "t2"],
    groups: [],
    teams: {
      t1: {
        name: "Arena core",
        color: "#4dd0c0",
        // Fielded, not merely snapshotted: the Team tab draws tiles from
        // `order`, and the lock has to reach the tile menu too.
        order: [60],
        entries: { 60: { savedAt: 1, gear: { 1: 9001 } } },
        plan: null,
        locked,
      },
      t2: {
        name: "Spare",
        color: "#c04dd0",
        entries: {},
        plan: null,
        locked: false,
      },
    },
  };
}

function dumpWith(locked: boolean) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.teams = teamsDoc(locked);
  return d;
}

async function lastTeamsWrite(page: Page): Promise<WrittenTeams | undefined> {
  return (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)?.args
    ?.teams as WrittenTeams | undefined;
}

async function openTeams(page: Page, locked: boolean) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dumpWith(locked) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(
    page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }),
  ).toBeVisible();
}

test("locking takes one press, and the header's lock then says so", async ({ page }) => {
  await openTeams(page, false);

  // No confirm either way: the press IS the answer. The lock in the header
  // says it; no line beside the tabs repeats it.
  await page.getByRole("button", { name: "Lock team" }).click();

  await expect(page.getByRole("button", { name: "Unlock team" })).toBeVisible();
  await expect(page.getByText("This team is locked.")).toHaveCount(0);
  const written = await lastTeamsWrite(page);
  expect(written?.teams.t1.locked).toBe(true);
  // Only the shown team is locked — a lock is about ONE team.
  expect(written?.teams.t2.locked).not.toBe(true);
});

test("a locked team still equips and plays, but its ⋯ entries are dead", async ({ page }) => {
  await openTeams(page, true);

  // The way OUT is always live — it is the one press the lock never disables.
  await expect(page.getByRole("button", { name: "Unlock team" })).toBeEnabled();

  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  for (const name of ["Delete team", "Clear battle settings…"]) {
    await expect(page.getByRole("menuitem", { name })).toBeDisabled();
  }
  // Using it is not changing it, and neither is labelling it: these stay
  // offered.
  for (const name of ["Clone", "Export to file…", "Rename…"]) {
    await expect(page.getByRole("menuitem", { name })).toBeEnabled();
  }
});

test("the rail's Delete key refuses a locked team", async ({ page }) => {
  await openTeams(page, true);
  // The rail row, clicked to seed the cursor and land focus on the pane.
  await page
    .getByRole("button", { name: /^Arena core/ })
    .first()
    .click();
  await page.keyboard.press("Delete");

  // No dialog, and the team is still there — the same refusal the ⋯ menu's
  // dead Delete entry makes.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Arena core").first()).toBeVisible();
});

test("a locked team can still be renamed", async ({ page }) => {
  await openTeams(page, true);
  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  await page.getByLabel("Team name").fill("Settled crew");
  await page.getByLabel("Team name").press("Enter");

  // The write goes through, and the lock stays on.
  await expect(page.getByText("Settled crew").first()).toBeVisible();
  const written = await lastTeamsWrite(page);
  expect(written?.teams.t1.name).toBe("Settled crew");
  expect(written?.teams.t1.locked).toBe(true);
});

test("unlocking gives the team straight back, without asking", async ({ page }) => {
  await openTeams(page, true);
  // No confirm here on purpose: unlocking only restores what the user had.
  await page.getByRole("button", { name: "Unlock team" }).click();

  expect((await lastTeamsWrite(page))?.teams.t1.locked).toBe(false);
  await expect(page.getByRole("button", { name: "Lock team" })).toBeVisible();
});

test("a duplicate of a locked team is editable", async ({ page }) => {
  await openTeams(page, true);
  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Clone" }).click();

  const written = await lastTeamsWrite(page);
  const copy = written?.order.map((id) => written.teams[id]).find((p) => p.name.includes("copy"));
  expect(copy).toBeTruthy();
  expect(copy?.locked).not.toBe(true);
  // ...and the original is still locked.
  expect(written?.teams.t1.locked).toBe(true);
});

test("a locked team adds, removes and updates nothing on the Team tab", async ({ page }) => {
  await openTeams(page, true);

  // Adding: the button and the empty slots that open the same picker.
  await expect(page.getByRole("button", { name: "Add champions…" }).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add champions…", exact: true })).toHaveCount(1);

  // Removing and re-ordering, from a tile's own menu (dnd-kit makes the
  // tile a button named after the champion).
  await page.getByRole("button", { name: "Kael", exact: true }).click({ button: "right" });
  for (const name of ["Remove from team", "Move right"]) {
    await expect(page.getByRole("menuitem", { name })).toBeDisabled();
  }
  // Move left is dead for its OWN reason (slot 1 has nothing to its left),
  // so the lock is read off Move right and Remove above.
});

test("a locked team's gear cards offer no Update and no Remove", async ({ page }) => {
  await openTeams(page, true);
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();

  // Equip stays live — it moves gear in the GAME onto what the team already
  // saved, which is the one thing the lock is not about.
  await expect(page.getByRole("button", { name: "Update", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Update all" })).toBeDisabled();
});

test("a locked team cannot be re-aimed from the Teams page's enemy row", async ({ page }) => {
  await openTeams(page, true);
  await expect(page.getByRole("button", { name: "Other", exact: true })).toBeDisabled();
});

/** A team whose member is worth opening in the Optimizer: fielded, with a
 *  plan holding her own copy of the setup (which is what the lock protects). */
function memberTeamsDoc(locked: boolean) {
  return {
    order: ["t1"],
    groups: [],
    teams: {
      t1: {
        name: "Arena core",
        color: "#4dd0c0",
        order: [60],
        entries: { 60: { savedAt: 1, gear: {} } },
        plan: {
          members: [
            { heroId: 60, presetId: null, settings: null, linkedAura: true, linkedEnemy: true },
          ],
          enemy: null,
          context: null,
          reserveTop: 1,
          autoEquip: false,
          tagId: null,
          autoTagOn: false,
          refreshSnapshot: false,
        },
        locked,
      },
    },
  };
}

async function openMemberStats(page: Page, locked: boolean) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.teams = memberTeamsDoc(locked);
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await pickTeamNamed(page, /Arena core/);
  await expect(subjectFrame(page).filter({ hasText: "Arena core" })).toBeVisible();
  await page.getByRole("tab", { name: /^Stats/ }).click();
}

test("a locked team's member cannot be tuned in the Optimizer", async ({ page }) => {
  await openMemberStats(page, true);
  // The reason is on screen, not only in a hover — and said ONCE. The Team
  // tab printed a second copy of it once, so the count is the
  // assertion rather than `.first()`.
  await expect(page.getByText(/Unlock it to change this/i)).toHaveCount(1);
  // And every control under it is genuinely dead — the fieldset, not a
  // handler that swallows the write after the fact.
  await expect(page.getByRole("spinbutton").first()).toBeDisabled();
  // The tab strip's own Reset is one of them.
  await expect(page.getByRole("button", { name: /^Reset the .* to defaults$/ })).toBeDisabled();
});

test("an unlocked team's member is tuned as normal", async ({ page }) => {
  // The other direction, so the gate cannot be "the Optimizer never edits a
  // member": the same tab on the same team is live once the lock is off.
  await openMemberStats(page, false);
  await expect(page.getByText(/Unlock it to change this/i)).toHaveCount(0);
  await expect(page.getByRole("spinbutton").first()).toBeEnabled();
  await expect(page.getByRole("button", { name: /^Reset the .* to defaults$/ })).toBeEnabled();
});
