/**
 * Backup & sync — the Settings card that carries a player's own work between
 * two PCs.
 *
 * The behaviours worth pinning here are the ones a user would lose work over:
 *
 * - There is ALWAYS a folder: an empty setting means
 *   the app's own data folder, never "off", so no control is ever disabled
 *   for want of one.
 * - Changing the folder OFFERS to move what is already there, and declining
 *   leaves the old folder untouched.
 * - Recorded fights live in that folder with everything else. Switching them
 *   off asks what to do with the ones already saved.
 * - A restore ASKS first, and cancelling it writes nothing at all.
 * - Restoring is ONE door: a "Restore…" dialog listing
 *   the folder's latest copy, the earlier backups, and a file from anywhere.
 *   It opens even with no backup folder, because "from a file" is exactly what
 *   someone reaches for when the folder is gone or the backup is on a stick.
 * - The card says what is actually in the folder — including that another PC
 *   left newer work there, which is the whole point of the feature.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

const SHARED = "D:\\OneDrive\\ruestmeister";

/** The config with a shared folder already chosen — the state every spec
 *  about the feature's behaviour (rather than about switching it on) wants. */
function configWithFolder(patch: Record<string, unknown> = {}) {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  return {
    ...base,
    profile: { ...(base.profile as object), dir: SHARED, ...patch },
  };
}

/** A folder that is reachable and holds work from the other PC. */
function statusWith(patch: Record<string, unknown> = {}) {
  return {
    ...(DEFAULT_RESPONSES.profile_status as object),
    dir: SHARED,
    // A folder the user PICKED, so the readout speaks of the shared copy
    // rather than of the app default it falls back to.
    is_default: false,
    ok: true,
    ...patch,
  };
}

/** The "Keep them" switch, by the row it belongs to — never by position,
 *  which changes the moment a row is added above it. */
function keepFightsSwitch(page: Page) {
  return page.locator(`xpath=//*[text()="Keep them"]/../..`).getByRole("switch");
}

async function openSettings(page: Page, overrides: Record<string, unknown> = {}) {
  await mockTauri(page, { overrides });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Backup", { exact: true })).toBeVisible();
}

test("with no folder named, the app default stands in and everything works", async ({ page }) => {
  await openSettings(page);

  // "Off" is gone as a state: an empty setting IS a
  // folder — the app's own — so nothing is disabled for want of one, and the
  // row shows where that is rather than reading as "nowhere".
  await expect(page.getByRole("button", { name: "Back up now" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Restore…" })).toBeEnabled();
  await expect(page.getByPlaceholder(/Roaming\\ruestmeister$/)).toBeVisible();
  await expect(page.getByText(/This PC only/)).toBeVisible();

  // And nothing was WRITTEN on the way in — resolving a default folder is not
  // the same as backing up into it.
  const calls = await readInvokeLog(page);
  expect(calls.filter((c) => c.command === "profile_backup")).toHaveLength(0);
});

test("changing the folder offers to move the work, and declining leaves it", async ({ page }) => {
  await openSettings(page, {
    pick_path: SHARED,
    profile_folder_size: { files: 2140, bytes: 1_503_238_553 },
  });

  await page.getByRole("button", { name: "Browse…" }).last().click();

  // The prompt counts first: the SIZE is the whole reason someone declines.
  await expect(page.getByText(/2140 files \(1\.4 GB\)/)).toBeVisible();
  await declineConfirm(page);

  // Declined means declined — the folder still changed, but nothing moved.
  const calls = await readInvokeLog(page);
  expect(calls.filter((c) => c.command === "profile_move_folder")).toHaveLength(0);
  await expect
    .poll(async () => {
      const saves = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
      const last = saves.at(-1)?.args as { config?: { profile?: { dir?: string } } } | undefined;
      return last?.config?.profile?.dir ?? null;
    })
    .toBe(SHARED);
});

test("accepting the move copies everything across", async ({ page }) => {
  await openSettings(page, {
    pick_path: SHARED,
    profile_folder_size: { files: 3, bytes: 2048 },
    profile_move_folder: { moved: 3, bytes: 2048, failed: 0, oldRemoved: true },
  });

  await page.getByRole("button", { name: "Browse…" }).last().click();
  await acceptConfirm(page, "Move");

  await expect(page.getByText(/Moved 3 files \(2\.0 KB\)/)).toBeVisible();
  const calls = await readInvokeLog(page);
  expect(calls.filter((c) => c.command === "profile_move_folder")).toHaveLength(1);
});

test("a move that could not finish says the old folder is untouched", async ({ page }) => {
  await openSettings(page, {
    pick_path: SHARED,
    profile_folder_size: { files: 3, bytes: 2048 },
    profile_move_folder: { moved: 1, bytes: 512, failed: 2, oldRemoved: false },
  });

  await page.getByRole("button", { name: "Browse…" }).last().click();
  await acceptConfirm(page, "Move");

  // The one thing the user must know: nothing was lost. A partial move never
  // deletes the only remaining copy.
  await expect(page.getByText(/Try again/)).toBeVisible();
});

test("the card says what the folder holds, and that another PC left work", async ({ page }) => {
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({
      sync_ms: 1_700_000_000_000,
      sync_machine: "PC-B",
      incoming: true,
      backups: 7,
      newest_backup_ms: 1_700_000_000_000,
    }),
  });

  // The headline the user acts on: someone else's newer work is waiting.
  // The BADGE is the whole of that news — the readout used to repeat it as a
  // third line, which said the same thing twice and changed the card's height
  // to do it.
  await expect(page.getByText("Work waiting", { exact: true })).toBeVisible();
  await expect(page.getByText(/Newer work from/)).toBeHidden();

  // The two lines it DOES carry are the two questions a folder has to answer.
  await expect(page.getByText(/Current copy saved .* by PC-B/)).toBeVisible();
  await expect(page.getByText(/7 backups kept/)).toBeVisible();
});

/**
 * The readout is EXACTLY TWO LINES whatever the folder holds.
 *
 * It answers a beat after the page paints, so a block that appeared — at two,
 * three or four lines depending on the folder — shoved the buttons under it
 * every time. Height is now reserved, not grown, so
 * this measures the block rather than trusting the markup.
 */
async function readoutHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const line = [...document.querySelectorAll("span")].find((el) =>
      /Current copy saved|No work saved here yet|Checking…|cannot be used|access is denied/.test(
        el.textContent ?? "",
      ),
    );
    const box = line?.parentElement?.getBoundingClientRect();
    return box ? Math.round(box.height) : -1;
  });
}

test("the readout is the same height whatever the folder holds", async ({ page }) => {
  // A busy folder: work from another PC, a pile of backups, fights saved.
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({
      sync_ms: 1_700_000_000_000,
      sync_machine: "PC-B",
      incoming: true,
      backups: 7,
      newest_backup_ms: 1_700_000_000_000,
      fights: 201,
      fight_bytes: 356_515_840,
    }),
  });
  await expect(page.getByText(/7 backups kept/)).toBeVisible();
  const busy = await readoutHeight(page);

  // An empty one: nothing saved, no backups, no fights.
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({ sync_ms: null, backups: 0 }),
  });
  await expect(page.getByText("No work saved here yet.")).toBeVisible();
  expect(await readoutHeight(page)).toBe(busy);

  // And a broken one — the error case is the same two lines tall, so even
  // failing to reach the folder does not move the buttons.
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({
      ok: false,
      // A KEY plus its values, as the backend sends it — `uiMsg` renders it.
      detail: { key: "backend.profileCannotWrite", params: { error: "access is denied" } },
    }),
  });
  await expect(page.getByText("can't save here: access is denied")).toBeVisible();
  expect(await readoutHeight(page)).toBe(busy);
});

test("an unreachable folder says so instead of claiming to be ready", async ({ page }) => {
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({
      ok: false,
      detail: { key: "backend.profileCannotWrite", params: { error: "access is denied" } },
    }),
  });

  await expect(page.getByText("unreachable")).toBeVisible();
  await expect(page.getByText("can't save here: access is denied")).toBeVisible();
});

test("a restore asks first, and cancelling writes nothing", async ({ page }) => {
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({ sync_ms: 1_700_000_000_000, sync_machine: "PC-B" }),
  });

  await page.getByRole("button", { name: "Restore…" }).click();
  // The folder's current copy is pre-selected — the answer almost everyone
  // wants — so committing the dialog aims at it without a further click.
  await page.getByRole("button", { name: "Restore" }).last().click();
  await declineConfirm(page);

  const calls = await readInvokeLog(page);
  expect(calls.filter((c) => c.command === "profile_restore")).toHaveLength(0);
});

test("accepting the restore applies it and reports what landed", async ({ page }) => {
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({ sync_ms: 1_700_000_000_000, sync_machine: "PC-B" }),
  });

  await page.getByRole("button", { name: "Restore…" }).click();
  await page.getByRole("button", { name: "Restore" }).last().click();
  await acceptConfirm(page, "Restore");

  // It ran against the shared copy — no path, which is what "latest" means.
  const calls = await readInvokeLog(page);
  const restores = calls.filter((c) => c.command === "profile_restore");
  expect(restores).toHaveLength(1);
  expect((restores[0].args as { path: string | null }).path).toBeNull();

  // And the user is told, in items rather than table names.
  await expect(page.getByText(/Restored 2 saved things from PC-B/)).toBeVisible();
});

test("earlier backups list, and a snapshot is marked as kept for good", async ({ page }) => {
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({ backups: 2 }),
    profile_backups: [
      {
        path: `${SHARED}\\backups\\2026-08-20T1815-PC-A.json`,
        name: "2026-08-20T1815-PC-A.json",
        modified_ms: 1_700_000_000_000,
        protected: false,
      },
      {
        path: `${SHARED}\\backups\\pre-restore-2026-08-19T0902.json`,
        name: "pre-restore-2026-08-19T0902.json",
        modified_ms: 1_699_000_000_000,
        protected: true,
      },
    ],
  });

  await page.getByRole("button", { name: "Restore…" }).click();
  // The pre-restore snapshot is marked as the one that is never thinned.
  await expect(page.getByText("kept for good")).toBeVisible();

  // Picking one and committing names the FILE, not the shared copy.
  await page.getByText("pre-restore-2026-08-19T0902.json").click();
  await page.getByRole("button", { name: "Restore" }).last().click();
  await acceptConfirm(page, "Restore");
  const calls = await readInvokeLog(page);
  const restores = calls.filter((c) => c.command === "profile_restore");
  expect(restores).toHaveLength(1);
  expect((restores[0].args as { path: string }).path).toContain("pre-restore-");
});

test("fights report what the folder holds, in one line", async ({ page }) => {
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({ fights: 201, fight_bytes: 356_515_840 }),
  });

  // ONE number and its size — fights live in the backup folder with everything
  // else now, so there is no local-vs-shared pair to be out of step with, and
  // no "copy them over" button to press.
  await expect(page.getByText(/201 saved, 340 MB in the folder above/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy fights now" })).toBeHidden();
});

test("switching fights off asks what to do with the ones already saved", async ({ page }) => {
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({ fights: 201, fight_bytes: 356_515_840 }),
    profile_drop_fights: 201,
  });

  // The switch is on by default — an app that records fights and throws them
  // away on exit is not what a replay archive means.
  const keep = keepFightsSwitch(page);
  await expect(keep).toBeChecked();
  await keep.uncheck();

  // A big removal asks (the house rule), and KEEPING them is a real answer.
  await expect(page.getByText(/The folder holds 201 battles \(340 MB\)/)).toBeVisible();
  await declineConfirm(page);
  let calls = await readInvokeLog(page);
  expect(calls.filter((c) => c.command === "profile_drop_fights")).toHaveLength(0);
  // Declining still applies the SETTING — new fights stop being kept; only the
  // old ones stay.
  expect(calls.filter((c) => c.command === "profile_apply_fight_setting")).toHaveLength(1);

  // Saying yes deletes them and says how many went.
  await openSettings(page, {
    get_config: configWithFolder(),
    profile_status: statusWith({ fights: 201, fight_bytes: 356_515_840 }),
    profile_drop_fights: 201,
  });
  await keepFightsSwitch(page).uncheck();
  await acceptConfirm(page, "Delete them");
  await expect(page.getByText("Deleted 201 battles.")).toBeVisible();
  calls = await readInvokeLog(page);
  expect(calls.filter((c) => c.command === "profile_drop_fights")).toHaveLength(1);
});

test("with fights off, the card says they only last the session", async ({ page }) => {
  await openSettings(page, {
    get_config: configWithFolder({ keep_fights: false }),
    profile_status: statusWith({ keep_fights: false }),
  });

  await expect(page.getByText("The app deletes them when you close it.")).toBeVisible();
});

test("choosing a folder writes it to the config", async ({ page }) => {
  await openSettings(page, { pick_path: SHARED });

  await page.getByRole("button", { name: "Browse…" }).last().click();

  // The settings screen autosaves; the folder lands in the saved config.
  await expect
    .poll(async () => {
      const calls = await readInvokeLog(page);
      const saves = calls.filter((c) => c.command === "save_config");
      const last = saves.at(-1)?.args as { config?: { profile?: { dir?: string } } } | undefined;
      return last?.config?.profile?.dir ?? null;
    })
    .toBe(SHARED);
});
