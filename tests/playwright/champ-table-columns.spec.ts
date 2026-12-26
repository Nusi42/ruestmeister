/**
 * The champion table's columns HOLD STILL while it scrolls (`steadyColumnsSx`).
 *
 * Only the rows in view are mounted, and a fast wheel shows skeletons first: a
 * layout sized by what is mounted moved the header with every window of rows,
 * and shrank it to its words over skeletons.
 */
import { demoStore } from "./demo-account";
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, defaultConfigForTest, mockTauri } from "./tauri-mock";

type Champ = Record<string, unknown> & { id: number };

/** The demo roster many times over: plain champions first, everything they
 *  wear and the long numbers only further down. */
function roster(n: number) {
  const dump = structuredClone(demoStore()) as unknown as { champions: { champions: Champ[] } };
  const kinds = dump.champions.champions;
  dump.champions.champions = Array.from({ length: n }, (_, i) => ({
    ...kinds[i % kinds.length]!,
    ...(i < n / 2 && { level: 1, artifacts: {}, masteries: [] }),
    id: i < kinds.length ? kinds[i]!.id : 50_000 + i,
  }));
  return dump;
}

async function open(page: Page, width: number, language = "en-US") {
  await page.setViewportSize({ width, height: 900 });
  const config = defaultConfigForTest() as Record<string, unknown> & { roster?: object };
  await mockTauri(page, {
    overrides: {
      store_get: roster(600),
      get_config: {
        ...(DEFAULT_RESPONSES.get_config as object),
        ...config,
        language,
        roster: {
          show_collection: true,
          show_vault: true,
          show_reserve: true,
          view_champions: "table",
          view_picker: "grid",
          view_teams: "card",
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button").nth(5).click();
  await expect(page.locator("thead th").first()).toBeVisible();
  await expect(page.locator("tbody tr").nth(5)).toBeVisible();
}

/** Every set of column widths a frame painted, scrolling through the list. */
const scrollThrough = (page: Page, down: boolean) =>
  page.evaluate(async (down) => {
    const table = document.querySelector("thead")!.closest("table")!;
    let box: HTMLElement = table.parentElement!;
    while (!/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement!;
    const heads = [...table.querySelectorAll("thead th")];
    const all: number[][] = [];
    const note = () => {
      const now = heads.map((h) => Math.round(h.getBoundingClientRect().width));
      if (all.at(-1)?.join() !== now.join()) all.push(now);
    };
    const frame = () =>
      new Promise<void>((r) => {
        requestAnimationFrame(() => r());
      });
    note();
    const step = (box.scrollHeight / 24) * (down ? 1 : -1);
    for (let i = 0; i < 24; i++) {
      box.scrollTop += step;
      for (let k = 0; k < 3; k++) {
        await frame();
        note();
      }
    }
    // The skeletons filled in.
    await new Promise<void>((r) => {
      setTimeout(r, 400);
    });
    note();
    return { all, at: box.scrollTop };
  }, down);

for (const width of [1900, 2600])
  test(`at ${width} px the planned widths fit, and no column moves in any frame`, async ({
    page,
  }) => {
    await open(page, width);
    const seen = await scrollThrough(page, true);
    expect(seen.at).toBeGreaterThan(5000);
    expect(seen.all).toHaveLength(1);
  });

test("where they do not fit, a column only grows, and only once", async ({ page }) => {
  await open(page, 1300);
  const { all, at } = await scrollThrough(page, true);
  expect(at).toBeGreaterThan(5000);
  all.slice(1).forEach((now, i) => {
    now.forEach((w, col) => expect(w).toBeGreaterThanOrEqual(all[i]![col]!));
  });
  expect((await scrollThrough(page, false)).all).toHaveLength(1);
});

for (const language of ["en-US", "de-DE"])
  test(`${language}: no header word is cut`, async ({ page }) => {
    await open(page, 2600, language);
    const cut = await page
      .locator("thead th")
      .evaluateAll((all) => all.filter((h) => h.scrollWidth > h.clientWidth + 1).length);
    expect(cut).toBe(0);
  });
