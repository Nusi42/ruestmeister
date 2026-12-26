/**
 * A BATTLE ROW OF THE TODAY CARD: their faces fill
 * the row up to the win mark before a "+N", and the row's menu copies a
 * picture of the battle as it reads open.
 */
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "./fixtures";
import { byArg, mockTauri, readInvokeLog } from "./tauri-mock";
import { openPage } from "./nav";

const team = (k: number) => [7500 + k, 3560 + k, 9000 + k, 4100 + k];
const battle = {
  id: "b1",
  kind: "tagTeam",
  atMs: Date.now() - 60_000,
  enemyId: 101,
  enemyName: "Tag Enemy",
  enemyTeams: [team(0), team(10), team(20)],
  enemyPower: 900_000,
  enemyAccountPower: 5_000_000,
  teams: [{ id: 201, name: "One" }],
  myPower: 870_000,
  won: true,
  points: 8,
  rounds: [true, true],
  chance: 0.6,
  tryN: 1,
  how: "auto",
};

async function openLog(page: Page, width: number, b: object = battle): Promise<Locator> {
  await page.setViewportSize({ width, height: 1080 });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { battles: [b], avoided: [], gems: [] },
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [{ id: "s1", k: "arena", kind: (b as { kind: string }).kind, teamIds: [201] }],
            },
          ],
          currentId: "r1",
        },
        legLog: { legs: {} },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  const row = page.getByTestId("leg-log").locator("[data-battle-row]").first();
  await expect(row).toBeVisible();
  return row;
}

/** Their faces drawn on the row (the row keeps none of ours), the "+N",
 *  and whether every face ends before the win mark. */
const enemyFaces = (row: Locator) =>
  row.evaluate((el) => {
    const faces = [...el.querySelectorAll("[data-portrait]")];
    const mark = el.querySelector('[role="img"][aria-label="Won"]')!.getBoundingClientRect();
    // The "+N" rides on the strip: the row's "+8" points are not it.
    let strip = faces[0]!.parentElement!;
    while (!faces.every((f) => strip.contains(f))) strip = strip.parentElement!;
    return {
      faces: faces.length,
      more: Number(
        [...strip.querySelectorAll("span")]
          .find((s) => /^\+\d+$/.test(s.textContent ?? ""))
          ?.textContent?.slice(1) ?? 0,
      ),
      inside: faces.every((f) => f.getBoundingClientRect().right <= mark.left),
    };
  });

test("their faces fill the row up to the win mark, then the +N", async ({ page }) => {
  const row = await openLog(page, 2560);
  // Five was the old cap: the room beside them now shows more.
  await expect
    .poll(async () => {
      const r = await enemyFaces(row);
      return r.faces > 5 && r.faces + r.more === 12 && r.inside;
    })
    .toBe(true);
  const wide = (await enemyFaces(row)).faces;
  // Measured, not counted: a narrower card draws fewer, still all inside.
  await page.setViewportSize({ width: 1500, height: 1080 });
  await expect
    .poll(async () => {
      const r = await enemyFaces(row);
      return r.faces < wide && r.faces + r.more === 12 && r.inside;
    })
    .toBe(true);
});

const copies = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "plugin:clipboard-manager|write_image")
    .length;

test("the row's menu copies a picture of the battle, opened", async ({ page }) => {
  const row = await openLog(page, 1920);
  // Shut: the menu opens it, so the picture is what the screen shows.
  const open = page.getByTestId("leg-log").getByText("Try 1 · 8 points");
  await expect(open).toHaveCount(0);
  await row.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Copy a picture of this battle" }).click();
  await expect.poll(() => copies(page)).toBe(1);
  await expect(open).toBeVisible();
  await expect(page.getByText("Copied")).toBeVisible();
});

/** A Classic Arena battle that ran a while: its row has a length line. */
const classic = {
  ...battle,
  id: "b2",
  kind: "classic",
  enemyName: "Classic Enemy",
  enemyTeams: [team(0)],
  rounds: [],
  battleMs: 95_000,
  turns: 40,
};

test("a narrow row keeps the points and the result on one line", async ({ page }) => {
  // The window's least width: the row's length goes under its middle.
  const row = await openLog(page, 640, classic);
  const centre = (l: Locator) =>
    l.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2;
    });
  const points = row.getByText("+8", { exact: true });
  const mark = row.getByRole("img", { name: "Won", exact: true });
  await expect(points).toBeVisible();
  // The length stands on a line of its own under them.
  await expect(row.locator("[data-row-len]")).not.toBeEmpty();
  expect(Math.abs((await centre(points)) - (await centre(mark)))).toBeLessThan(2);
});

test("an opened battle names the enemy without a second result mark", async ({ page }) => {
  const row = await openLog(page, 1920, classic);
  await row.getByText("Classic Enemy").first().click();
  await expect(row.getByText("Try 1 · 8 points")).toBeVisible();
  // The row's own mark, and none after the name in the detail.
  await expect(row.getByRole("img", { name: "Won", exact: true })).toHaveCount(1);
});

/** The pixel width of every picture copied so far, read off each PNG's head. */
const copiedWidths = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as {
        __invokeLog: { command: string; args: { image: ArrayLike<number> } }[];
      }
    ).__invokeLog
      .filter((c) => c.command === "plugin:clipboard-manager|write_image")
      .map((c) => {
        const b = c.args.image;
        return ((b[16]! << 24) | (b[17]! << 16) | (b[18]! << 8) | b[19]!) >>> 0;
      }),
  );

test("a copied battle is as wide at any window width", async ({ page }) => {
  const row = await openLog(page, 1920, classic);
  const copy = async () => {
    await row.getByRole("button", { name: "More", exact: true }).first().click();
    await page.getByRole("menuitem", { name: "Copy a picture of this battle" }).click();
  };
  await copy();
  await expect.poll(() => copies(page)).toBe(1);
  const onScreen = await row.evaluate((el) => el.getBoundingClientRect().width);
  // The least window that keeps the page's two columns (the expanded class,
  // `WIDTH.medium`): under it the log stacks across the page and grows.
  await page.setViewportSize({ width: 1200, height: 1080 });
  await expect
    .poll(() => row.evaluate((el) => el.getBoundingClientRect().width))
    .toBeLessThan(onScreen);
  await copy();
  await expect.poll(() => copies(page)).toBe(2);
  const [wide, narrow] = await copiedWidths(page);
  expect(wide).toBeGreaterThan(0);
  expect(narrow).toBe(wide);
});
