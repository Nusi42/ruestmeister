/**
 * The two install paths in Settings — the game's folder and the launcher that
 * starts it.
 *
 * Both are independent: one launcher can own several installs, and a game
 * moved elsewhere still starts through the launcher that installed it. Both
 * are also optional, and an empty field means "find it" rather than "nothing"
 * — which is precisely why each row says where its value LANDED. A stored
 * string alone cannot tell a typo from a working path.
 *
 * WHERE it says so changed. The verdict arrives from Rust after
 * the page paints, so a line rendered UNDER the field grew the card by two
 * lines on every visit and shoved the settings column down. It now lives in
 * the row own hover, which costs no height — and a FAILURE additionally wears
 * a badge beside the label, because something broken has to be visible without
 * hovering. These specs pin both halves of that split.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

/** Opens Settings with the Game & launch card on screen. */
async function openSettings(
  page: import("@playwright/test").Page,
  overrides: Record<string, unknown> = {},
) {
  await mockTauri(page, { overrides });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Game & start")).toBeVisible();
}

/** The text field of the row this label names. */
function pathField(page: import("@playwright/test").Page, label: string) {
  return page.getByRole("textbox").and(page.locator(`xpath=//*[text()="${label}"]/../..//input`));
}

/** What the row (i) says — the row own hover, which is where the verdict
 *  about where a value landed now lives. */
async function pathTip(page: import("@playwright/test").Page, label: string) {
  await page
    .locator(`xpath=//*[text()="${label}"]/following-sibling::*[name()='svg']`)
    .first()
    .hover();
  // A previous row tooltip can still be fading out, so two are briefly in
  // the DOM at once — the last is always the one just opened.
  return page.getByRole("tooltip").last();
}

test("an auto-detected path shows what was found, not an empty box", async ({ page }) => {
  await openSettings(page, {
    get_config: {
      ...(DEFAULT_RESPONSES.get_config as Record<string, unknown>),
      paths: { game_dir: "", launcher_exe: "", bundle_dir: "" },
    },
    path_status: {
      game_dir: {
        resolved: "C:\\Users\\t\\AppData\\Local\\PlariumPlay\\StandAloneApps\\rsl\\build",
        ok: true,
        explicit: false,
        detail: null,
      },
      launcher_exe: {
        resolved: "C:\\Users\\t\\AppData\\Local\\PlariumPlay\\PlariumPlay.exe",
        ok: true,
        explicit: false,
        detail: null,
      },
    },
  });

  // The field itself stays empty — that IS the setting ("auto-detect") — and
  // NOTHING is added to the card when the answer lands: a success costs no
  // line, which is the whole point of the move.
  await expect(pathField(page, "Game folder")).toHaveValue("");
  await expect(page.getByText(/Found automatically/)).toBeHidden();

  // The user can still see which install the app settled on — by asking.
  await expect(await pathTip(page, "Game folder")).toContainText(
    /Found automatically:.*StandAloneApps.*build/,
  );
  await expect(await pathTip(page, "Plarium Play")).toContainText(
    /Found automatically:.*PlariumPlay/,
  );
});

test("the hover names the DEFAULT location before this machine own answer", async ({ page }) => {
  await openSettings(page, {
    get_config: {
      ...(DEFAULT_RESPONSES.get_config as Record<string, unknown>),
      paths: { game_dir: "", launcher_exe: "", bundle_dir: "" },
    },
  });

  const tip = await pathTip(page, "Game folder");

  // "Looks in" is the app BEHAVIOUR — the same on every machine, and the half
  // someone pastes into a forum post when asking why a path did not resolve.
  // It keeps %LOCALAPPDATA% UNEXPANDED, which is exactly what makes it safe to
  // paste: the expanded form carries the reader own Windows account name.
  await expect(tip).toContainText("Looks in: %LOCALAPPDATA%");
  await expect(tip).toContainText("StandAloneApps");

  // Two SEPARATE lines, default first, so the shareable half can be copied
  // without dragging this machine own path along with it.
  const lines = await tip.locator("li").allInnerTexts();
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain("Looks in:");
  expect(lines[1]).toContain("Found");

  // The default line NEVER names a real user folder — that is the whole point.
  expect(lines[0]).not.toContain("C:");
  expect(lines[0]).not.toContain("test");

  // The launcher row says the same about its own fixed home.
  await expect(await pathTip(page, "Plarium Play")).toContainText("Looks in: %LOCALAPPDATA%");
});

test("a path that is not there says so, and says where it looked", async ({ page }) => {
  await openSettings(page, {
    path_status: {
      game_dir: {
        resolved: "D:\\typo\\build",
        ok: false,
        explicit: true,
        detail: { key: "backend.pathNoGameExe", params: { exe: "Raid.exe" } },
      },
      launcher_exe: {
        resolved: "D:\\typo\\PlariumPlay.exe",
        ok: false,
        explicit: true,
        detail: { key: "backend.pathNoLauncher", params: { exe: "PlariumPlay.exe" } },
      },
    },
  });

  // A FAILURE is visible without hovering — one badge per broken row, so a
  // moved install cannot hide behind a tooltip nobody opens.
  await expect(page.getByText("not found")).toHaveCount(2);

  // …and the reason is one hover away, on the row it belongs to.
  await expect(await pathTip(page, "Game folder")).toContainText("No Raid.exe in this folder");
  await expect(await pathTip(page, "Plarium Play")).toContainText("PlariumPlay.exe is not here");
});

test("typing a game folder re-checks it and saves it, leaving the launcher alone", async ({
  page,
}) => {
  await openSettings(page);

  await pathField(page, "Game folder").fill("D:\\Games\\Raid");

  // The check follows the DRAFT, so it is asked about what is on screen.
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) => c.command === "path_status" && c.args.gameDir === "D:\\Games\\Raid",
      ),
    )
    .toBe(true);

  // …and the debounced autosave writes it, with the launcher still on auto —
  // the two fields are independent.
  await expect
    .poll(async () => {
      const saves = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
      const last = saves.at(-1)?.args.config as { paths?: Record<string, string> } | undefined;
      return last?.paths;
    })
    .toMatchObject({ game_dir: "D:\\Games\\Raid", launcher_exe: "" });
});

test("Browse fills the field it belongs to", async ({ page }) => {
  await openSettings(page, { pick_path: "E:\\Plarium\\PlariumPlay.exe" });

  // Two Browse buttons, one per path: the launcher's must not write the game's
  // field. Ordered as the card renders them — game folder, then launcher.
  await page.getByRole("button", { name: "Browse…" }).nth(1).click();

  await expect(pathField(page, "Plarium Play")).toHaveValue("E:\\Plarium\\PlariumPlay.exe");
  await expect(pathField(page, "Game folder")).toHaveValue("C:\\Games\\Raid");
});

test("a cancelled Browse changes nothing", async ({ page }) => {
  // Null is what the real plugin returns when the picker is dismissed.
  await openSettings(page, { pick_path: null });

  await page.getByRole("button", { name: "Browse…" }).first().click();

  await expect(pathField(page, "Game folder")).toHaveValue("C:\\Games\\Raid");
});
