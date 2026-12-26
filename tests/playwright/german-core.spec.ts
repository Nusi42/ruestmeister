/**
 * The German catalog on screen: the app's frame (sidebar, status lights,
 * Home, the account menu, About) reads German once the language is German,
 * on the made-up demo account (`demo-account.ts`).
 *
 * With `DE_SHOTS=<folder>` it also saves each screen as a PNG there, for a
 * reviewer who reads a translated page whole (docs/wording.md, "Translations").
 * The pictures are evidence, never compared.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoHeroSearch,
  demoHeroStats,
  demoStore,
} from "./demo-account";
import deDE from "../../src/i18n/catalogs/de-DE";

/** The German catalog's text for a key, so a reworded string moves the test with it. */
const de = (key: keyof typeof deDE) => deDE[key] as string;

test.use({ viewport: { width: 1600, height: 960 }, colorScheme: "dark" });

const SHOTS = process.env.DE_SHOTS;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForLoadState("networkidle");
  // A menu fades in; the picture is evidence, so it waits for the fade.
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function boot(page: Page) {
  const board = DEFAULT_RESPONSES.account_board as Record<string, unknown>;
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  await page.addInitScript(() => localStorage.setItem("ruestmeister.lang", "de-DE"));
  await mockTauri(page, {
    overrides: {
      store_get: demoStore(),
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: Date.now() - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: { ...board, account: DEMO_ACCOUNT_VIEW },
      hero_search: demoHeroSearch(),
      hero_stats: demoHeroStats(),
    },
  });
  await page.goto("/");
}

test("the app's frame reads German", async ({ page }) => {
  await boot(page);
  for (const key of ["nav.home", "nav.gear", "nav.places", "nav.relics", "nav.settings"] as const) {
    const name = de(key);
    await expect(page.getByRole("button", { name, exact: true }).first()).toBeVisible();
  }
  await shot(page, "01-home");

  await page.getByRole("button", { name: "Champions", exact: true }).first().click();
  await expect(page.getByRole("button", { name: de("select.onlySelected") })).toBeVisible();
  await shot(page, "02-champions");

  await page.getByRole("button", { name: "Filter", exact: true }).click({ button: "right" });
  await expect(page.getByText(de("savedFilter.noneYet"))).toBeVisible();
  await shot(page, "03-saved-filters");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: DEMO_ACCOUNT_VIEW.name }).click();
  await expect(page.getByRole("menuitem", { name: /Im Spiel/ })).toBeVisible();
  await shot(page, "04-account-menu");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Über Rüstmeister/ }).click();
  await expect(page.getByRole("tab", { name: de("about.whatsNew") })).toBeVisible();
  await shot(page, "05-about");
});
