/**
 * A collection screen comes back as it was left: the scroll offset and the
 * selection survive leaving the screen and returning — for the app's lifetime, never across a
 * restart, like every retained state. A dialog built from the same component still
 * opens fresh (the champion picker — `champion-picker.spec.ts`).
 *
 * The scroll restore is the part that broke once: the retained offset laid
 * the virtualized window out but never reached the scroll ELEMENT, which a
 * top-of-list reset also ran on at mount — so the screen showed the spacer
 * above an out-of-view window until the next wheel. These specs read the
 * element, not the state.
 */
import { SYNC_BULK_READY_EVENT } from "../../src/appEvents";
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test, type Page } from "./fixtures";
import { afterCalls, DEFAULT_RESPONSES, emitTauriEvent, mockTauri } from "./tauri-mock";

/** How often the app reads the store before the test syncs. */
const BOOT_STORE_READS = 1;

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** The virtualized list's scroll element — the one scrollable box on the
 *  screen. Null while nothing scrolls (the list is still mounting). */
async function listScrollTop(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const el = [...document.querySelectorAll("div")].find(
      (d) => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === "auto",
    );
    return el ? el.scrollTop : null;
  });
}

async function scrollListTo(page: Page, top: number) {
  await expect.poll(() => listScrollTop(page), { message: "a scrolling list" }).not.toBeNull();
  await page.evaluate((top) => {
    const el = [...document.querySelectorAll("div")].find(
      (d) => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === "auto",
    );
    if (!el) throw new Error("no scrolling list found");
    el.scrollTop = top;
  }, top);
  await expect.poll(() => listScrollTop(page)).toBe(top);
}

/** The default store with a vault big enough to scroll: `n` unworn
 *  artifacts over five sets, on top of the two worn defaults. */
function vaultOf(n: number) {
  const base = DEFAULT_RESPONSES.store_get as { artifacts: { artifacts: unknown[] } };
  const dump = structuredClone(base);
  for (let i = 0; i < n; i++) {
    dump.artifacts.artifacts.push({
      id: 20000 + i,
      kindId: (i % 6) + 1,
      setKindId: (i % 5) + 1,
      rankId: 5,
      rarityId: 4,
      level: 16,
      ascendLevel: 0,
      requiredFraction: 0,
      readOnly: false,
      heroId: 0,
      isActivated: true,
      primary: { id: 1, isAbsolute: 1, level: 0, statValue: 1000, mValue: 0, glyphValue: 0 },
      secondary: [],
    });
  }
  return dump;
}

/** The default store with a roster big enough to scroll. */
function rosterOf(n: number) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as {
    champions: { champions: unknown[] };
  };
  dump.champions.champions = Array.from({ length: n }, (_, i) => ({
    id: 1000 + i,
    typeId: 1001 + (i % 50),
    name: `Champ ${i}`,
    level: 60,
    grade: 6,
    ascendLevel: 5,
    empowerLevel: 0,
    blessingGrade: 0,
    marker: 0,
    inStorage: false,
    inReserve: false,
    locked: false,
    artifacts: [],
  }));
  return dump;
}

test("the Gear screen comes back scrolled and selected as it was left", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockTauri(page, { overrides: { bridge_health: OFFLINE, store_get: vaultOf(150) } });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("152 pieces")).toBeVisible();

  await page.getByText("+16", { exact: true }).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await scrollListTo(page, 1200);

  // Away…
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  // …and back.
  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(() => listScrollTop(page)).toBe(1200);
});

test("the Champions screen comes back scrolled and selected as it was left", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockTauri(page, { overrides: { bridge_health: OFFLINE, store_get: rosterOf(600) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();

  // The first roster row (row 0 is the header).
  await page.getByRole("row").nth(1).click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await scrollListTo(page, 1500);

  // Away…
  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("2 pieces")).toBeVisible();
  // …and back.
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect.poll(() => listScrollTop(page)).toBe(1500);
});

test("pieces arriving under the same filter leave the Gear screen where it is", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  // A sync brings one more piece — as a farm run's drop or sale does.
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      store_get: afterCalls(BOOT_STORE_READS, vaultOf(150), {
        ...vaultOf(151),
        // The vault was written: its family tag moved, so the app reads it.
        familyMs: { artifacts: 2, champions: 1, bonuses: 1 },
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("152 pieces")).toBeVisible();
  await scrollListTo(page, 1200);

  await emitTauriEvent(page, SYNC_BULK_READY_EVENT, null);
  await expect(page.getByText("153 pieces")).toBeVisible();
  await expect.poll(() => listScrollTop(page)).toBe(1200);

  // A filter the user changes starts the view at the top.
  await page.getByRole("tab", { name: "Accessories", exact: true }).click();
  await page.getByRole("tab", { name: "Artifacts", exact: true }).click();
  await expect(page.getByText("153 pieces")).toBeVisible();
  await expect.poll(() => listScrollTop(page)).toBe(0);
});
