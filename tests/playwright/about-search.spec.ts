/**
 * About's search bar and folding chapters, both built
 * into `DocMarkdown`, so What's new has them too.
 *
 * The specs read the shipped README, so a count is never typed in: what the
 * bar's "n of N" says is checked against the marks on screen. A term is
 * picked for being in a few chapters, not for how often it appears.
 */
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { expect, test, type Locator, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, emitTauriEvent, mockTauri, readInvokeLog } from "./tauri-mock";

test.beforeEach(async ({ page }) => {
  await mockTauri(page);
});

async function openAbout(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /^About Rüstmeister/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Landed: the box flies in from the app's name, and a box read mid-flight
  // is scaled.
  await expect
    .poll(() =>
      dialog.evaluate(
        (el) =>
          el.ownerDocument.getAnimations().filter(
            // A scroll box's own (a scroll timeline) runs as long as it is there.
            (a) =>
              a.playState === "running" &&
              a.timeline === el.ownerDocument.timeline &&
              a.effect?.getTiming().iterations !== Infinity,
          ).length,
      ),
    )
    .toBe(0);
  return {
    dialog,
    field: dialog.getByPlaceholder("Search this text…"),
    count: dialog.getByRole("status"),
    previous: dialog.getByRole("button", { name: "Previous", exact: true }),
    next: dialog.getByRole("button", { name: "Next", exact: true }),
    chapter: (name: string) => dialog.getByRole("button", { name, exact: true }),
  };
}

/** The number of distinct hits marked on screen — a hit that crosses bold
 *  text is two marks under one number. */
async function markedHits(dialog: Locator): Promise<number> {
  return dialog.evaluate(
    (el) =>
      new Set([...el.querySelectorAll("[data-doc-hit]")].map((m) => m.getAttribute("data-doc-hit")))
        .size,
  );
}

/** Which hit wears the strong mark, and how far its middle sits from the
 *  middle of the box that scrolls it (px), and that box's scroll offset. */
async function currentHit(dialog: Locator) {
  return dialog.evaluate((el) => {
    const mark = el.querySelector("[data-doc-hit-current]") as HTMLElement | null;
    if (mark == null) return null;
    let box = mark.parentElement;
    while (box != null && getComputedStyle(box).overflowY !== "auto") box = box.parentElement;
    if (box == null) return null;
    const m = mark.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    return {
      index: Number(mark.getAttribute("data-doc-hit")),
      offCentre: Math.abs(m.top + m.height / 2 - (b.top + b.height / 2)),
      scrollTop: box.scrollTop,
      maxScroll: box.scrollHeight - box.clientHeight,
    };
  });
}

/** True when the hit is centred, or as near as the scroll's ends allow. */
function centred(hit: NonNullable<Awaited<ReturnType<typeof currentHit>>>): boolean {
  return hit.offCentre <= 4 || hit.scrollTop === 0 || hit.scrollTop >= hit.maxScroll - 1;
}

test("typing marks every hit and counts them", async ({ page }) => {
  const { dialog, field, count } = await openAbout(page);
  // One letter is not a search yet.
  await field.fill("p");
  await expect(dialog.locator("[data-doc-hit]")).toHaveCount(0);

  await field.fill("plarium");
  await expect(count).toHaveText(/^1 of \d+$/);
  const total = Number((await count.textContent())!.split(" of ")[1]);
  expect(total).toBeGreaterThan(1);
  // Case-insensitive, in the shown text: every hit is on screen and marked.
  expect(await markedHits(dialog)).toBe(total);
  const first = await currentHit(dialog);
  expect(first?.index).toBe(0);
});

test("next and previous move the strong mark and scroll it into view", async ({ page }) => {
  const { dialog, field, count, previous, next } = await openAbout(page);
  await field.fill("plarium");
  await expect(count).toHaveText(/^1 of \d+$/);
  const total = Number((await count.textContent())!.split(" of ")[1]);

  await field.press("Enter");
  await expect(count).toHaveText(`2 of ${total}`);
  await expect.poll(async () => (await currentHit(dialog))?.index).toBe(1);
  expect(centred((await currentHit(dialog))!)).toBe(true);
  await expect(dialog.locator("[data-doc-hit-current]").first()).toBeInViewport();

  await next.click();
  await expect(count).toHaveText(`${total >= 3 ? 3 : 1} of ${total}`);
  await field.press("Shift+Enter");
  await expect(count).toHaveText(`2 of ${total}`);
  await previous.click();
  await expect(count).toHaveText(`1 of ${total}`);
  // Back past the first is the last, which sits far down the guide.
  await previous.click();
  await expect(count).toHaveText(`${total} of ${total}`);
  const last = (await currentHit(dialog))!;
  expect(last.index).toBe(total - 1);
  expect(last.scrollTop).toBeGreaterThan(0);
  expect(centred(last)).toBe(true);
  await expect(dialog.locator("[data-doc-hit-current]").first()).toBeInViewport();
});

test("no hits says so and nothing jumps", async ({ page }) => {
  const { dialog, field, count, previous, next } = await openAbout(page);
  await field.fill("plarium");
  // Back past the first: the last hit, far down the guide.
  await previous.click();
  await expect.poll(async () => (await currentHit(dialog))?.scrollTop ?? 0).toBeGreaterThan(0);
  const before = (await currentHit(dialog))!.scrollTop;

  await field.fill("plariumzz");
  await expect(count).toHaveText("Nothing found");
  await expect(next).toBeDisabled();
  await expect(dialog.locator("[data-doc-hit]")).toHaveCount(0);
  const after = await dialog.evaluate((el) =>
    Math.max(...[...el.querySelectorAll("*")].map((n) => (n as HTMLElement).scrollTop)),
  );
  expect(after).toBe(before);
});

test("chapters start collapsed and a search expands the ones with hits", async ({ page }) => {
  const { dialog, field, chapter } = await openAbout(page);
  const files = chapter("Where your files are");
  const need = chapter("What you need");
  const first = chapter("First start");
  await expect(files).toHaveAttribute("aria-expanded", "false");
  await expect(need).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.getByText("%APPDATA%\\ruestmeister\\config.toml")).toHaveCount(0);

  // The reader's own fold, kept under the search and back after it.
  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "true");

  await field.fill("config.toml");
  await expect(files).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByText("config.toml").first()).toBeVisible();
  // A chapter without a hit stays as it was.
  await expect(need).toHaveAttribute("aria-expanded", "false");
  await expect(first).toHaveAttribute("aria-expanded", "true");

  await field.press("Escape");
  await expect(field).toHaveValue("");
  await expect(files).toHaveAttribute("aria-expanded", "false");
  await expect(first).toHaveAttribute("aria-expanded", "true");
  // Enter on a focused heading folds it, as a click does.
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-expanded", "false");
});

test("Ctrl-click expands and collapses every chapter; the menu offers both", async ({ page }) => {
  const { dialog, chapter } = await openAbout(page);
  const headings = dialog.locator("button[aria-expanded]");
  const n = await headings.count();
  expect(n).toBeGreaterThan(5);

  await chapter("First start").click({ modifiers: ["ControlOrMeta"] });
  await expect(dialog.locator('button[aria-expanded="true"]')).toHaveCount(n);
  await chapter("Home").click({ modifiers: ["ControlOrMeta"] });
  await expect(dialog.locator('button[aria-expanded="false"]')).toHaveCount(n);

  await chapter("Home").click({ button: "right" });
  await page.getByRole("menuitem", { name: /Expand all of them/ }).click();
  await expect(dialog.locator('button[aria-expanded="true"]')).toHaveCount(n);
});

test("What's new opens on the newest version's notes, the rest folded", async ({ page }) => {
  const { dialog } = await openAbout(page);
  await dialog.getByRole("tab", { name: "What's new" }).click();
  // The newest version is the first chapter: it alone stands open.
  await expect(dialog.locator('button[aria-expanded="true"]')).toHaveCount(1);
  await expect(dialog.locator("button[aria-expanded]").first()).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("Esc clears the search box, the next Esc closes About", async ({ page }) => {
  const { dialog, field } = await openAbout(page);
  // Ctrl+F reaches the box from anywhere in the dialog.
  await dialog.getByRole("tab", { name: "What's new" }).click();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(field).toBeFocused();
  await page.keyboard.type("fixed");
  await expect(dialog.locator("[data-doc-hit]").first()).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("the search bar holds still between empty, hits and no hits", async ({ page }) => {
  const { field, count, previous, next } = await openAbout(page);
  const box = async (l: Locator) => {
    const b = await l.boundingBox();
    return (
      b && {
        x: Math.round(b.x),
        y: Math.round(b.y),
        w: Math.round(b.width),
        h: Math.round(b.height),
      }
    );
  };
  const read = async () => ({
    // The field's frame: the text inside makes room for its clear button.
    field: await box(field.locator("xpath=..")),
    count: await box(count),
    previous: await box(previous),
    next: await box(next),
  });
  const empty = await read();

  await field.fill("plarium");
  await expect(count).toHaveText(/^1 of \d+$/);
  expect(await read()).toEqual(empty);

  await field.fill("plariumzz");
  await expect(count).toHaveText("Nothing found");
  expect(await read()).toEqual(empty);

  await field.fill("");
  await expect(count).toHaveText(" ");
  expect(await read()).toEqual(empty);
});

test("an agent's About search answers the hits and opens the box on them", async ({ page }) => {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...base,
        agent: {
          ...(base.agent as object),
          enabled: true,
          token: "0123456789abcdef0123456789abcdef",
        },
      },
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 11,
    method: "tools/call",
    params: {
      name: "ruestmeister.call",
      arguments: { name: "app.searchAbout", args: { query: "config.toml" } },
    },
    elicit: false,
  });
  await expect
    .poll(async () => (await readInvokeLog(page)).find((c) => c.command === "agent_reply"))
    .toBeTruthy();
  const reply = (await readInvokeLog(page)).find((c) => c.command === "agent_reply");
  const result = reply?.args.result as { content: { text: string }[]; isError?: boolean };
  expect(result.isError).toBeFalsy();
  expect(result.content[0].text).toMatch(/^\d+ hits for "config\.toml" in the user guide/);
  expect(result.content[0].text).toContain("Where your files are");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByPlaceholder("Search this text…")).toHaveValue("config.toml");
  await expect(
    dialog.getByRole("button", { name: "Where your files are", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.locator("[data-doc-hit-current]").first()).toBeInViewport();
});
