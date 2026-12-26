/**
 * Dropping a file on the window, from any screen.
 *
 * The behaviours worth pinning here are the ones that decide whether a drop is
 * safe to offer at all:
 *
 * - The window accepts a drop on EVERY screen, not just the one whose feature
 *   the file belongs to. That is the whole point: a saved backup dropped on
 *   the Champions page is still a saved backup.
 * - A recognised file ASKS before it does anything, with the same question
 *   the equivalent button asks. Dropping a file is easy to do by accident and
 *   a restore overwrites work, so the drop is a shortcut to the action, never
 *   a way around its confirmation. Cancelling writes nothing.
 * - A file we do not recognise is NAMED as such and nothing happens — no
 *   guessing from the extension, no half-applied import.
 * - The file is identified before it is interpreted, so the app never parses
 *   a body it has not first confirmed is ours.
 */
import { expect, test } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { DEFAULT_RESPONSES, dropFiles, mockTauri, readInvokeLog } from "./tauri-mock";

/** The file the drop hands over. Matches the mock's `identify` answer,
 *  because it is that answer's `path` — not the dragged path — that the
 *  handler restores from: identification is what resolves what to open. */
const DROPPED = (DEFAULT_RESPONSES.identify as { path: string }).path;

test("a dropped backup asks before it restores, and cancelling writes nothing", async ({
  page,
}) => {
  await mockTauri(page);
  await page.goto("/");

  await dropFiles(page, [DROPPED]);

  // The same question the Backup card asks — a drop is a shortcut to the
  // action, not a way around its confirmation.
  await declineConfirm(page);

  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "identify")).toBe(true);
  expect(log.some((c) => c.command === "profile_restore")).toBe(false);
});

test("accepting the drop restores it and says what landed", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");

  await dropFiles(page, [DROPPED]);
  await acceptConfirm(page, "Restore");

  await expect(page.getByTestId("drop-result")).toContainText(/restored/i);

  const log = await readInvokeLog(page);
  const restore = log.find((c) => c.command === "profile_restore");
  expect(restore, "the restore ran").toBeTruthy();
  // Restored from the DROPPED file, not from the shared folder — the path the
  // user handed us is the one that must be read.
  expect(restore?.args.path).toBe(DROPPED);
});

test("an unrecognised file is named as such and nothing is applied", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      identify: {
        path: "C:\\Users\\me\\holiday.png",
        name: "holiday.png",
        size: 90_000,
        kind: null,
        format: null,
        app_version: null,
        // The backend sends a KEY plus its values now, not a sentence — the
        // UI renders it through `uiMsg`. Same words on screen.
        detail: { key: "backend.dropUnsupported" },
      },
    },
  });
  await page.goto("/");

  await dropFiles(page, ["C:\\Users\\me\\holiday.png"]);

  // Told, not silently swallowed: the user did something deliberate.
  await expect(page.getByTestId("drop-result")).toContainText(/can't open this kind of file/i);

  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "profile_restore")).toBe(false);
  // And no confirmation was ever raised for a file we cannot use.
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the drop works from a page that has nothing to do with backups", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");

  // Away from Settings entirely — the window accepts the file wherever the
  // user happens to be, which is the reason this lives at the root.
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("button", { name: "Champions", exact: true })).toBeVisible();

  await dropFiles(page, [DROPPED]);
  await acceptConfirm(page, "Restore");

  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "profile_restore")).toBe(true);
});

test("a drop that changes nothing still takes the overlay down", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");

  // A drag that hands over no path at all — a folder shortcut, a dragged
  // selection the webview could not resolve. Nothing is restored, and that is
  // fine; what must NOT happen is the dimmed overlay staying up. No `leave`
  // event follows a `drop`, so if this drop does not clear it, nothing ever
  // will and the window is unusable for the rest of the session.
  await dropFiles(page, []);

  await expect(page.getByTestId("drop-overlay")).toHaveCount(0);
});

test("a restore whose settings did not land says so, however it was started", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      profile_restore: {
        ...(DEFAULT_RESPONSES.profile_restore as Record<string, unknown>),
        config_applied: false,
        config_error: "the settings file is read-only",
      },
    },
  });
  await page.goto("/");

  await dropFiles(page, [DROPPED]);
  await acceptConfirm(page, "Restore");

  // The rows landed, so this IS a restore — but the half that did not land is
  // the half the user has to redo by hand, and reporting a clean success
  // would hide it. The drop shares the Backup card's wording precisely so
  // this cannot be true in one place and forgotten in the other.
  const said = page.getByTestId("drop-result");
  await expect(said).toContainText(/restored/i);
  await expect(said).toContainText(/read-only/i);
});

test("the file is identified before anything reads its body", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");

  await dropFiles(page, [DROPPED]);
  await acceptConfirm(page, "Restore");

  const log = await readInvokeLog(page);
  const identifiedAt = log.findIndex((c) => c.command === "identify");
  const restoredAt = log.findIndex((c) => c.command === "profile_restore");
  expect(identifiedAt).toBeGreaterThanOrEqual(0);
  expect(restoredAt).toBeGreaterThan(identifiedAt);
});
