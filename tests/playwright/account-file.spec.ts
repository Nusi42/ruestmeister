/**
 * An account as one file, both ways: the export says what goes in and sends
 * only what is ticked; the import shows what is in the file before anything
 * is written, from the menu and from a drop alike, and a refused file says
 * why and imports nothing.
 */
import { expect, test, type Page } from "./fixtures";
import { openPage } from "./nav";
import { byArg, dropFiles, mockTauri, readInvokeLog } from "./tauri-mock";

const FILE = "C:\\Users\\me\\ruestmeister_Moonfall_2026-01-01.zip";
const PEEK = {
  kind: "account",
  format: 1,
  app_version: "0.7.1",
  written_ms: 1_767_000_000_000,
  account_id: "um-made-up",
  label: "Moonfall",
  last_sync_ms: 1,
  champions: 412,
  pieces: 3208,
  teams: 14,
  cpu: "Made-up CPU",
  cpu_cores: 8,
  optimizer_cores: 7,
  auto_finish: true,
  converge_seconds: 70,
  arena: true,
  logs: 2,
  fights: 0,
  note: "The Optimizer misses a build.",
  imported_as: null,
};
const OTHER = "C:\\Users\\me\\ruestmeister_Sunfall_2026-01-01.zip";
const dropped = (path: string) => ({
  path,
  name: "x.zip",
  size: 9,
  kind: "account",
  format: 1,
  app_version: "0.7.1",
  detail: null,
});
const ACCOUNTS = [
  {
    account_id: "test-social-1",
    label: "Test Account",
    last_sync_ms: 2,
    artifacts: 0,
    champions: 0,
  },
  {
    account_id: "um-made-up",
    label: "Clan mate",
    last_sync_ms: 1,
    artifacts: 0,
    champions: 0,
    imported_ms: 5,
  },
];

async function boot(page: Page, overrides: Record<string, unknown> = {}) {
  await mockTauri(page, {
    overrides: {
      store_accounts: ACCOUNTS,
      pick_path: FILE,
      account_file_read: PEEK,
      account_import: "um-made-up",
      ...overrides,
    },
  });
  await page.goto("/");
}
const menu = (page: Page) => page.locator("button", { hasText: "Test Account" }).first().click();
const calls = async (page: Page, command: string) =>
  (await readInvokeLog(page)).filter((c) => c.command === command);

test("an export sends what is ticked, then shows the file", async ({ page }) => {
  await boot(page);
  await menu(page);
  await page.getByRole("button", { name: "Export Test Account" }).click();
  const dialog = page.getByRole("dialog");
  // The account always goes; battles only when asked for.
  await expect(dialog.getByRole("checkbox", { name: "Account" })).toBeDisabled();
  await expect(dialog.getByRole("checkbox", { name: "Recorded battles" })).not.toBeChecked();
  await dialog.getByRole("checkbox", { name: "Arena record" }).uncheck();
  await dialog.getByRole("textbox", { name: "Note" }).fill("It misses a build");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();

  await expect(dialog.getByText("ruestmeister_Test_2026-01-01.zip")).toBeVisible();
  expect((await calls(page, "account_export"))[0]!.args).toEqual({
    accountId: "test-social-1",
    parts: { arena: false, logs: true, fights: false },
    note: "It misses a build",
  });
  await dialog.getByRole("button", { name: "Show in folder" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await calls(page, "export_show"))[0]!.args).toEqual({
    name: "ruestmeister_Test_2026-01-01.zip",
  });
});

test("an import shows the file first and lands under the name given", async ({ page }) => {
  await boot(page);
  await menu(page);
  await page.getByRole("menuitem", { name: /Import an account/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Auto-finish after 70 s, 7 of 8 CPU cores")).toBeVisible();
  await expect(dialog.getByText("The Optimizer misses a build.")).toBeVisible();
  expect(await calls(page, "account_import")).toEqual([]);

  await dialog.getByRole("textbox", { name: "Name here" }).fill("Clan mate");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await calls(page, "account_import"))[0]!.args).toEqual({ path: FILE, name: "Clan mate" });
  // The imported account is the one shown now.
  await expect(page.locator("button", { hasText: "Clan mate" }).first()).toBeVisible();
});

test("a dropped file opens the same dialog, and an earlier import is replaced", async ({
  page,
}) => {
  await boot(page, {
    identify: dropped(FILE),
    account_file_read: { ...PEEK, imported_as: "Clan mate" },
  });
  await dropFiles(page, [FILE]);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Name here" })).toHaveValue("Clan mate");
  await expect(dialog.getByRole("button", { name: "Replace" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await calls(page, "account_import")).toEqual([]);
});

test("a second file dropped on the open dialog brings its own name", async ({ page }) => {
  await boot(page, {
    identify: byArg("path", { [FILE]: dropped(FILE), [OTHER]: dropped(OTHER) }),
    account_file_read: byArg("path", { [FILE]: PEEK, [OTHER]: { ...PEEK, label: "Sunfall" } }),
  });
  await dropFiles(page, [FILE]);
  const name = page.getByRole("dialog").getByRole("textbox", { name: "Name here" });
  await expect(name).toHaveValue("Moonfall");
  await dropFiles(page, [OTHER]);
  await expect(name).toHaveValue("Sunfall");
});

test("replacing the account on screen reads the store again", async ({ page }) => {
  await boot(page);
  await openPage(page, "Teams");
  const importIt = async (shown: string) => {
    await page.locator("button", { hasText: shown }).first().click();
    await page.getByRole("menuitem", { name: /Import an account/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("button", { hasText: "Clan mate" }).first()).toBeVisible();
  };
  const reads = async () =>
    (await calls(page, "store_get")).filter((c) => c.args?.accountId === "um-made-up").length;
  await importIt("Test Account");
  await expect.poll(reads).toBeGreaterThan(0);
  const before = await reads();
  await importIt("Clan mate");
  await expect.poll(reads).toBeGreaterThan(before);
});

test("only an imported account has files to show", async ({ page }) => {
  await boot(page);
  await menu(page);
  await expect(page.getByRole("button", { name: "Show the files of Test Account" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show the files of Clan mate" }).click();
  await expect.poll(() => calls(page, "account_files_show")).toHaveLength(1);
});
