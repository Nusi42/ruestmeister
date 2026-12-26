/**
 * A member card's own actions live on its status line.
 *
 * They used to sit behind a ⋯ menu in the card header, which hid two of the
 * three things a card can do behind a click and put the control furthest from
 * the button it belongs beside. All three are buttons now, ordered by what is
 * wanted most with the destructive one LAST, so a mis-aimed click lands on a
 * harmless button rather than on Remove.
 *
 * Both of the moved actions ASK first: Update replaces a saved snapshot and
 * Remove forgets one, and nothing on screen could bring either back. Equip
 * keeps its own preview→confirm pipeline and is covered in gear-presets.
 */
import { expect, test } from "./fixtures";
import { acceptConfirm, confirmDialog, declineConfirm } from "./confirm";
import {
  artifactRow,
  championRow,
  DEFAULT_RESPONSES,
  mockTauri,
  readInvokeLog,
} from "./tauri-mock";

/** Slots 2-7 (every slot she can use besides slot 1), worn and saved alike: a
 *  snapshot that leaves a usable slot empty has a state of its own. */
const FILL = { "2": 9012, "3": 9013, "4": 9014, "5": 9015, "6": 9016, "7": 9017 };
const FILL_ROWS = Object.entries(FILL).map(([slot, id]) => artifactRow(id, Number(slot)));

/** A one-member team. `saved` is the piece the SNAPSHOT names; champion 60
 *  wears 9001 — so passing 9001 is an in-sync member and 9002 a drifted one. */
function teamDump(saved: number, bare: string[] = []) {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 1), ...FILL_ROWS] },
    champions: {
      champions: [
        championRow(60, 1001, { "1": 9001, ...FILL }),
        championRow(61, 1002, { "1": 9002 }),
      ],
    },
    teams: {
      order: ["t1"],
      teams: {
        t1: {
          id: "t1",
          name: "CB team",
          color: null,
          entries: {
            "60": {
              savedAt: 1_700_000_000_000,
              gear: {
                ...{ "1": saved, ...FILL },
                ...Object.fromEntries(bare.map((s) => [s, undefined])),
              },
            },
          },
          plan: null,
        },
      },
    },
  };
}

async function openTeam(page: import("@playwright/test").Page, saved = 9002, bare: string[] = []) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: teamDump(saved, bare) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  await expect(page.getByText("CB team").first()).toBeVisible();
}

test("the card offers its three actions as buttons, not behind a menu", async ({ page }) => {
  await openTeam(page);

  for (const name of ["Equip", "Update", "Remove"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  // The per-member ⋯ is gone. The TEAM's own menu (Rename / Delete team) is a
  // different control and stays.
  await expect(page.getByRole("button", { name: /^Actions for / })).toHaveCount(0);
});

test("Remove sits last, after the harmless buttons", async ({ page }) => {
  await openTeam(page);

  // Source order is what a mis-aimed click and a tab-through both follow.
  // By accessible NAME, not text: Replace and Remove are glyphs, so their
  // name is the aria-label.
  const labels = (
    await page
      .getByRole("button")
      .evaluateAll((els) => els.map((b) => b.getAttribute("aria-label") ?? b.textContent ?? ""))
  ).filter((n) => /^(Equip|Update|Replace…|Remove)$/.test(n));
  expect(labels).toEqual(["Equip", "Update", "Replace…", "Remove"]);
});

test("Update asks before it replaces the saved snapshot", async ({ page }) => {
  await openTeam(page);

  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(confirmDialog(page)).toContainText("Their saved gear becomes");
  // Declining writes nothing at all.
  await declineConfirm(page);
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("store_save_teams");

  // ...and accepting saves, without touching the game (the read-only rule:
  // re-snapshotting reads gear the account store already holds).
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await acceptConfirm(page, "Update");
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "store_save_teams"))
    .toBe(true);
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("execute_equip");
});

test("Remove asks before it forgets the member", async ({ page }) => {
  await openTeam(page);

  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(confirmDialog(page)).toContainText("forgotten");
  await declineConfirm(page);
  // Still there.
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await acceptConfirm(page, "Remove");
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
});

test("asking about one member and cancelling leaves the next ask workable", async ({ page }) => {
  await openTeam(page);

  // The pending-id state is keyed per member; a cancelled ask must clear it,
  // or the same button would be inert on its second press.
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await declineConfirm(page);
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(confirmDialog(page)).toBeVisible();
  await declineConfirm(page);
});

test("Update is dead while the snapshot already matches what she wears", async ({ page }) => {
  // Snapshot names the piece she is wearing — re-freezing would write the
  // same thing back, so the button is inert and says why.
  await openTeam(page, 9001);

  const update = page.getByRole("button", { name: "Update", exact: true });
  await expect(update).toBeDisabled();
  // A disabled button swallows its own hover, so the explanation rides the
  // anchor span (MaybeIconLabel) — which is what makes it reachable at all.
  await page.getByRole("img", { name: "As saved" }).first().hover();
  await expect(update).toBeDisabled();

  // Equip is dead for the same reason, and Remove never is.
  await expect(page.getByRole("button", { name: "Equip", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toBeEnabled();
});

test("a drifted member can be updated, and that is what settles it", async ({ page }) => {
  await openTeam(page);

  const update = page.getByRole("button", { name: "Update", exact: true });
  await expect(update).toBeEnabled();
  await update.click();
  await acceptConfirm(page, "Update");

  // Re-frozen onto the gear she wears: the member is in sync, so the button
  // that just ran is now the one with nothing left to do.
  await expect(page.getByRole("img", { name: "As saved" }).first()).toBeVisible();
  await expect(update).toBeDisabled();
});

test("a sold saved piece is skipped, not a reason to refuse the whole equip", async ({ page }) => {
  // Snapshot names slot 1 = 9002 (on the account, drifted) and slot 2 = 7777
  // (never in the artifacts list, so: sold). Equip must stay live and move
  // what it can rather than refusing over the piece it cannot.
  const dump = teamDump(9002) as Record<string, unknown>;
  (dump.teams as { teams: { t1: { entries: Record<string, unknown> } } }).teams.t1.entries["60"] = {
    savedAt: 1_700_000_000_000,
    gear: { "1": 9002, "2": 7777 },
  };
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  await expect(page.getByText("CB team").first()).toBeVisible();

  // The card reports the worse of the two states, and both buttons stay live.
  await expect(page.getByRole("button", { name: "Equip", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Update", exact: true })).toBeEnabled();
});

test("with every saved piece gone, Equip gives up where Update does not", async ({ page }) => {
  // Nothing movable: the one saved piece left the account. This is the single
  // case where the two buttons deliberately disagree.
  const dump = teamDump(9002) as Record<string, unknown>;
  (dump.teams as { teams: { t1: { entries: Record<string, unknown> } } }).teams.t1.entries["60"] = {
    savedAt: 1_700_000_000_000,
    gear: { "2": 7777 },
  };
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  await expect(page.getByText("CB team").first()).toBeVisible();

  await expect(page.getByRole("button", { name: "Equip", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Update", exact: true })).toBeEnabled();
});

test("a snapshot that leaves a usable slot empty says so and says which", async ({ page }) => {
  // She wears all seven pieces; the snapshot saved slot 1 and 2 only.
  await openTeam(page, 9001, ["3", "4", "5", "6", "7"]);

  const mark = page.getByRole("img", { name: "5 slots empty" }).first();
  await expect(mark).toBeVisible();
  await expect(page.getByRole("img", { name: "As saved" })).toHaveCount(0);
  // The Gear tab and the team list say it too: worse than drift, less than gone.
  await expect(page.getByRole("tab", { name: "Gear · 5 slots empty" })).toBeVisible();
  await expect(page.getByLabel("5 slots empty").filter({ hasText: "5" })).toBeVisible();
  await mark.hover();
  await expect(page.getByRole("tooltip")).toContainText(/leaves .*Boots.* empty/);
  // Equip cannot fill an empty slot and says so; Update can.
  const equip = page.getByRole("button", { name: "Equip", exact: true });
  await expect(equip).toBeDisabled();
  await expect(page.getByRole("button", { name: "Update", exact: true })).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath("team-empty-slots.png") });
});
