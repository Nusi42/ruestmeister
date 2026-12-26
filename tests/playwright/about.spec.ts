/**
 * About / What's new: the app's name opens it, and both shipped docs render.
 *
 * The docs are compiled in (`?raw`), so this also guards the renderer — if
 * `DocMarkdown`'s grammar breaks, the headings below stop appearing.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

test.beforeEach(async ({ page }) => {
  await mockTauri(page);
});

test("the app name opens About, showing the version and the README", async ({ page }) => {
  await page.goto("/");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: /^About Rüstmeister/ }).click();
  await expect(dialog).toBeVisible();

  // The version comes from the backend — the app can only report what it is.
  await expect(dialog.getByText("v1.2.3")).toBeVisible();

  // A `##` heading out of the shipped README, rendered as a section title.
  await expect(dialog.getByText("First start", { exact: true })).toBeVisible();

  // The README's table survived the grammar: a cell from "Where your files
  // are", once its chapter is expanded — every chapter opens collapsed.
  await dialog.getByRole("button", { name: "Where your files are", exact: true }).click();
  await expect(dialog.getByText("%APPDATA%\\ruestmeister\\config.toml")).toBeVisible();
});

test("the herald rolls his titles, and stands still for reduced motion", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^About Rüstmeister/ }).click();
  const herald = page.getByTestId("herald");
  await expect(herald.getByText(/^Keeper of the Hoard, .* and so forth\.$/).first()).toBeVisible();
  const running = () => herald.evaluate((el) => el.getAnimations({ subtree: true }).length);
  expect(await running()).toBe(1);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(running).toBe(0);
  // Standing still, the whole scroll shows, once.
  const [box, inner] = await herald.evaluate((el) => [el.clientHeight, el.scrollHeight]);
  expect(inner).toBe(box);

  // It is the About tab's: the release notes have the box to themselves.
  await page.getByRole("dialog").getByRole("tab", { name: "What's new" }).click();
  await expect(herald).toHaveCount(0);
});

test("What's new renders the release history", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^About Rüstmeister/ }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "What's new" }).click();

  // The history's own version heading, not the app's reported version.
  await expect(dialog.getByText("v0.3.0", { exact: false })).toBeVisible();
});

test("About closes again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^About Rüstmeister/ }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("About opens again after it was closed", async ({ page }) => {
  // The box reports landing on a timer; one restarted on every app render
  // never fired, and the name could not open it a second time.
  // The Battle page polls, so the app re-renders all along.
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  const dialog = page.getByRole("dialog");
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: /^About Rüstmeister/ }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
  }
});

test("the masthead wears the build number, and About agrees with it", async ({ page }) => {
  await page.goto("/");

  // The version is ON the sidebar's masthead, so "which build is this?" is
  // answered without opening anything.
  const masthead = page.getByRole("button", { name: /^About Rüstmeister/ });
  await expect(masthead.getByText("v1.2.3")).toBeVisible();

  // It is also in the button's accessible name — the stamp is 9.5px gold, so
  // a screen reader has to get it from somewhere the eye is not needed.
  await expect(masthead).toHaveAccessibleName("About Rüstmeister, version 1.2.3");

  // Both surfaces name the SAME build. They read one fetch, and a screenshot
  // showing two different versions would be a very confusing bug report.
  await masthead.click();
  await expect(page.getByRole("dialog").getByText("v1.2.3")).toBeVisible();
});

/**
 * The box opening BY ITSELF.
 *
 * `about.seen_version` is the whole state, and its shape carries both
 * answers: empty is a PC that has never run this app, and a version that is
 * not the running one is an update since it was last read. The fixture's
 * default is the running version, which is why every other spec in the suite
 * opens on the page it asked for rather than behind this dialog.
 */
function seenVersion(seen: string) {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  return { ...base, about: { seen_version: seen } };
}

test("a first start opens the README by itself", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: seenVersion("") } });
  await page.goto("/");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Never opened here, so what the app IS comes before what changed in it.
  await expect(dialog.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByText("First start", { exact: true })).toBeVisible();
});

test("a version the user has not seen opens What's new", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: seenVersion("1.0.0") } });
  await page.goto("/");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("tab", { name: "What's new" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a version already read opens nothing", async ({ page }) => {
  // The fixture's own default — the running build, already seen.
  await mockTauri(page);
  await page.goto("/");

  await expect(page.getByRole("dialog")).toBeHidden();
});

test("being shown the notes is remembered, so the next start is quiet", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: seenVersion("1.0.0") } });
  await page.goto("/");

  await expect(page.getByRole("dialog")).toBeVisible();
  // Written AS IT OPENS, not on close: a reader who dismisses it unread has
  // still been shown it, and a write on close would re-open it every start.
  await expect
    .poll(async () => {
      const log = await readInvokeLog(page);
      const wrote = log.filter((call) => call.command === "save_config").at(-1);
      return (wrote?.args.config as { about?: { seen_version?: string } } | undefined)?.about
        ?.seen_version;
    })
    .toBe("1.2.3");
});
