/**
 * Filtering gear by WHO wears it (picked in the Who-wears-it dialog), and champions by the tags on the gear
 * they wear. The two-champion fixture: Kael (60)
 * wears 9001, Athel (61) wears 9002.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** Default tag ids: "Arena" is 0, "Optimized for" 19 — both visible. */
const ARENA = 0;
const OPT = 19;

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** The fixture with each champion WEARING her piece (the default dump
 *  equips nobody), plus the tags and anything else the case needs. */
function store(tags: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as {
    champions: { champions: { id: number; artifacts: unknown }[] };
  };
  for (const c of dump.champions.champions)
    c.artifacts = { "60": { "1": 9001 }, "61": { "2": 9002 } }[String(c.id)] ?? {};
  return { ...dump, tags, ...extra };
}

async function open(page: Page, nav: string, storeGet: unknown) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { bridge_health: OFFLINE, store_get: storeGet } });
  await page.goto("/");
  await page.getByRole("button", { name: nav, exact: true }).click();
}

/** The wearer row's Add opens the Who-wears-it dialog. */
async function openWearers(page: Page) {
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "+ Add" }).click();
  return page.getByRole("dialog").filter({ hasText: "Who wears it" });
}

test("gear narrows to champions ticked in the dialog, and Not worn by flips it", async ({
  page,
}) => {
  await open(page, "Gear", store({}));
  await expect(page.getByText("2 pieces")).toBeVisible();
  const dialog = await openWearers(page);
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: "Pick", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();
  await expect(page.getByText("worn by Kael")).toBeVisible();

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Not worn by them" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("not worn by Kael")).toBeVisible();
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();
});

test("gear narrows to a team's members, picked on the Team tab", async ({ page }) => {
  await open(
    page,
    "Gear",
    store(
      {},
      {
        teams: {
          order: ["p1"],
          teams: {
            p1: {
              name: "CB team",
              color: "#4dd0c0",
              entries: { "61": { savedAt: 1, gear: {} } },
            },
          },
        },
      },
    ),
  );
  const dialog = await openWearers(page);
  await dialog.getByRole("tab", { name: "Team" }).click();
  await expect(dialog.getByRole("tab", { name: "Past battle" })).toHaveCount(0);
  await dialog.getByText("CB team").click();
  await dialog.getByRole("button", { name: "Pick", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();
  await expect(page.getByText("worn by CB team")).toBeVisible();
});

test("champions narrow by the tags on the gear they wear", async ({ page }) => {
  // Kael's piece is Arena; Athel's carries Arena AND Optimized for.
  await open(page, "Champions", store({ gear: { "9001": [ARENA], "9002": [ARENA, OPT] } }));
  await expect(page.getByText("2 champions")).toBeVisible();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  const row = page
    .locator("div")
    .filter({ has: page.getByText("Gear tags", { exact: true }) })
    .last();

  // Any piece with Optimized for: Athel alone.
  await row.getByRole("button", { name: "Optimized for", exact: true }).click();
  await expect(page.getByText("1 of 2 champions")).toBeVisible();

  // Excluding Optimized for instead: Kael alone.
  await row.getByRole("button", { name: "Optimized for", exact: true }).click();
  await row.getByRole("button", { name: "Optimized for", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Must not have" }).click();
  await expect(page.getByText("1 of 2 champions")).toBeVisible();
  await expect(page.getByText("no Optimized for gear")).toBeVisible();
});

test("a picked team stands for its saved gear on Saved gear", async ({ page }) => {
  // The team's one member is Athel (wears 9002); its saved gear is both pieces.
  await open(
    page,
    "Gear",
    store(
      {},
      {
        teams: {
          order: ["p1"],
          teams: {
            p1: {
              name: "CB team",
              color: "#4dd0c0",
              entries: { "61": { savedAt: 1, gear: { "1": 9001, "2": 9002 } } },
            },
          },
        },
      },
    ),
  );
  const dialog = await openWearers(page);
  await dialog.getByRole("tab", { name: "Team" }).click();
  await dialog.getByText("CB team").click();
  await dialog.getByRole("button", { name: "Pick", exact: true }).click();
  await expect(page.getByText("1 of 2 pieces")).toBeVisible();
  await page.getByRole("button", { name: "Saved gear", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("in saved gear")).toBeVisible();
  await expect(page.getByText("1 of 2 pieces")).toHaveCount(0);
});

test("Clear all leads the chips, and the count stays in view", async ({ page }) => {
  await open(page, "Gear", store({}));
  const dialog = await openWearers(page);
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: "Pick", exact: true }).click();
  await page.keyboard.press("Escape");
  const clearAll = page.getByRole("button", { name: "Clear all", exact: true });
  const chip = page.getByRole("button", { name: /worn by Kael/ });
  await expect(clearAll).toBeVisible();
  const [a, b] = [await clearAll.boundingBox(), await chip.boundingBox()];
  expect(a!.x).toBeLessThan(b!.x);
  await expect(page.getByText("1 of 2 pieces")).toBeInViewport();
});
