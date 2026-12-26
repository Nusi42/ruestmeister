/**
 * Settings → Gear lists → "Sellfile rule": name the deciding rule on every
 * judged card, without engaging a toggle first.
 *
 * The Gear screen is where keeping and selling is decided, and "which rule
 * made this a sell?" is the question it exists to answer. Reading it used to
 * mean turning all three verdict toggles on — the long way round to a caption.
 *
 * This REVERSES the earlier ("a caption on every card is noise") for this one
 * screen, by setting. It touches no filter: the toggles stay where the user
 * left them and the counts do not move.
 */
import { expect, test, type Page } from "./fixtures";
import { artifactRow, DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { openSettingsTab } from "./nav";

const RULE = "Dump low Speed sets";
const VERDICTS = {
  fileName: "rules.sfc",
  ruleCount: 3,
  receivedMs: 1_700_000_000_000,
  items: [
    { id: 9001, keep: true, rule: "Keep sixes", matched: true, safeguarded: false },
    { id: 9002, keep: false, rule: RULE, matched: true, safeguarded: false },
  ],
};

function dump() {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.artifacts = { artifacts: [artifactRow(9001, 1), artifactRow(9002, 2)] };
  return d;
}

/** Opens the Gear screen with a sellfile answered for, and `show` as the
 *  stored Settings answer. */
async function openGear(page: Page, show: boolean) {
  const config = structuredClone(DEFAULT_RESPONSES.get_config) as {
    gear: Record<string, unknown>;
  };
  config.gear = { ...config.gear, show_sfc_verdict: show };
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: { store_get: dump(), get_config: config, sfc_verdicts: VERDICTS },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear", exact: true }).click();
  await expect(page.getByText("2 pieces")).toBeVisible();
}

test("on, a card names the rule that decided it — no toggle needed", async ({ page }) => {
  await openGear(page, true);
  await expect(page.getByText(RULE)).toBeVisible();
});

test("off, only the colour speaks", async ({ page }) => {
  await openGear(page, false);
  await expect(page.getByText(RULE)).toHaveCount(0);
});

test("the setting reaches a Gear screen that is already open", async ({ page }) => {
  // The point of applying rather than waiting for a restart: flip it and see.
  await openGear(page, false);
  await expect(page.getByText(RULE)).toHaveCount(0);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openSettingsTab(page, "Lists & views");
  await page.getByRole("switch", { name: "Sellfile rule" }).click();
  await page.getByRole("button", { name: "Gear", exact: true }).click();

  await expect(page.getByText(RULE)).toBeVisible();
});

test("it names rules without narrowing the list", async ({ page }) => {
  // No filter is touched: both pieces are still shown, and the verdict
  // toggles are where the user left them (off).
  await openGear(page, true);

  await expect(page.getByText("2 pieces")).toBeVisible();
  await page
    .getByRole("button", { name: /filter/i })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "SFC keep" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
