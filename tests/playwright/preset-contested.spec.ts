/**
 * Two members of one preset saved wearing the SAME piece.
 * Only one champion can wear it, so applying the preset used to
 * be first-come-last-served — the page warned and left the user to re-save
 * somebody. Resolving is now a gesture: pick who keeps each contested piece
 * and it is dropped from the others' snapshots.
 *
 * It edits saved snapshots, so it asks first (the `ConfirmProvider` rule), and
 * declining must leave the preset exactly as it was.
 */
import { expect, test, type Page } from "./fixtures";
import { artifactRow, DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { acceptConfirm, confirmDialog, declineConfirm } from "./confirm";

function championRow(id: number, typeId: number, artifacts: Record<string, number>) {
  return {
    id,
    typeId,
    level: 60,
    grade: 6,
    marker: 0,
    reserves: false,
    inStorage: false,
    inReserve: false,
    artifacts,
  };
}

/** Kael (60) and Athel (61) are both saved wearing #9002 in slot 1 — the
 *  contested piece. Kael also holds #9001, which nobody contests and must
 *  survive resolving untouched. */
function contestedDump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 2)] },
    champions: {
      champions: [championRow(60, 1001, { "1": 9001 }), championRow(61, 1002, { "2": 9002 })],
    },
    teams: {
      order: ["p1"],
      teams: {
        p1: {
          name: "CB team",
          color: "#4e9af1",
          entries: {
            "60": { savedAt: 1, gear: { "1": 9001, "2": 9002 } },
            "61": { savedAt: 1, gear: { "2": 9002 } },
          },
        },
      },
    },
  };
}

async function openPreset(page: Page) {
  await mockTauri(page, { overrides: { store_get: contestedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  await page
    .getByRole("button", { name: /CB team/ })
    .first()
    .click();
}

/** The teams family as last written to the store. */
async function savedPresets(page: Page) {
  const log = await readInvokeLog(page);
  const writes = log.filter((c) => c.command === "store_save_teams");
  const last = writes.at(-1);
  return last?.args?.teams as
    | { teams: Record<string, { entries: Record<string, { gear: Record<string, number> }> }> }
    | undefined;
}

test("the warning names the contested piece and offers to resolve it", async ({ page }) => {
  await openPreset(page);
  await expect(page.getByText(/saved with the same piece/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Resolve", exact: true })).toBeVisible();
});

test("the dialog names the gear and the champions, never their ids", async ({ page }) => {
  await openPreset(page);
  await page.getByRole("button", { name: "Resolve", exact: true }).click();

  const dialog = confirmDialog(page);
  // The piece is DRAWN — the same gear card as everywhere else, carrying its
  // icon and its stats, rather than a line of text naming an id.
  await expect(dialog.getByText("+16")).toBeVisible();
  await expect(dialog.getByRole("img").first()).toBeVisible();
  // ...and the claimants are named, so the choice is answerable.
  await expect(dialog.getByRole("button", { name: /Kael/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Athel/ })).toBeVisible();
  // Nothing in the dialog falls back to a raw "#1234".
  await expect(dialog.getByText(/#\d+/)).toHaveCount(0);
});

test("the warning is one line, and names the gear without its level", async ({ page }) => {
  await openPreset(page);
  const alert = page.getByRole("alert");
  // Set and slot, no id and no "Lv 16" — the card in the dialog carries the
  // numbers, the warning only has to say WHICH piece.
  await expect(alert).toContainText("Life Chestplate (Kael, Athel)");
  await expect(alert).not.toContainText("Lv ");
  await expect(alert.getByText(/#\d+/)).toHaveCount(0);

  // One line: the message box never grows past a single row of text.
  const box = await alert.locator(".MuiAlert-message").boundingBox();
  expect(box!.height).toBeLessThan(48);
});

test("resolving asks first, and declining changes nothing", async ({ page }) => {
  await openPreset(page);
  await page.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(confirmDialog(page)).toBeVisible();
  await declineConfirm(page);

  // Still contested: nothing was written, and the warning stands.
  await expect(page.getByText(/saved with the same piece/)).toBeVisible();
  expect(await savedPresets(page)).toBeUndefined();
});

test("the chosen champion keeps the piece; the others lose it", async ({ page }) => {
  await openPreset(page);
  await page.getByRole("button", { name: "Resolve", exact: true }).click();

  // Hand it to Athel (the second claimant), not the seeded default.
  await confirmDialog(page).getByRole("button", { name: /Athel/ }).click();
  await acceptConfirm(page, "Resolve");

  const saved = await savedPresets(page);
  const entries = saved?.teams.p1.entries;
  // Athel keeps #9002...
  expect(entries?.["61"].gear).toEqual({ "2": 9002 });
  // ...Kael loses it but keeps her uncontested piece, and stays a member.
  expect(entries?.["60"].gear).toEqual({ "1": 9001 });

  // The warning is gone with the conflict.
  await expect(page.getByText(/saved with the same piece/)).toHaveCount(0);
});

test('the "Gear worn" filter offers the states its members are actually in', async ({ page }) => {
  // The dimension read `null` for every member here, so every option counted
  // zero and `SetToggles` disabled the lot — the filter looked broken because
  // it was. Both members wear some but not all of
  // their slots, so "Partially equipped" is the one live option.
  await openPreset(page);
  await page.getByRole("button", { name: "Filter", exact: true }).click();

  const panel = page
    .getByRole("presentation")
    .filter({ has: page.getByRole("button", { name: "Partially equipped", exact: true }) })
    .last();
  const option = (name: string) => panel.getByRole("button", { name, exact: true });

  await expect(option("Partially equipped")).toBeEnabled();
  // The states nobody is in stay disabled — that part was always right.
  await expect(option("Fully equipped")).toBeDisabled();
  await expect(option("No gear")).toBeDisabled();

  // And it filters: picking the state both members are in keeps both.
  await option("Partially equipped").click();
  await page.keyboard.press("Escape");
  // The option's hover ("2 champions · Ctrl-click: all of them") says the
  // same words, and once the panel closes the pointer rests on whatever lay
  // under the option, whose own hover may open too. Hovers are portalled
  // outside the app root, so the summary is read inside it: waiting for
  // every hover to close raced them (two full runs met a tooltip that stayed).
  await expect(page.locator("#root").getByText(/2 champions/)).toBeVisible();
});
