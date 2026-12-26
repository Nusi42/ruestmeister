/**
 * The Update button must come alive as soon as a SYNC reveals that a member
 * wears something other than her snapshot: the drift is read
 * from the store, so a sync landing after app start has to reach the card.
 *
 * These PASS, and the user's bug is still open — so read them as what they
 * are. They pin the refresh chain from a store that reports changed data
 * through to the button's enabled state, by both doors: a user-driven Sync
 * and the quiet background poll. That much is known good, and these keep it
 * that way.
 *
 * What they do NOT reach is the release build. The bug reproduces there and
 * not under `tauri dev`, and the one behavioural difference between them
 * that touches this path is StrictMode's doubled effects (`main.tsx`), which
 * change how two close-together `syncEpoch` bumps interleave — the bulk-ready
 * one and the final `changed` one, seconds apart. Playwright runs the built
 * bundle but drives a MOCKED backend whose answers are instant, so the
 * overlap these tests create is not the overlap that breaks.
 *
 * Verified live against the real account, all of it healthy:
 * an equip DOES move the artifact counters (so the sync gate sees it), the
 * store held every changed champion's gear exactly as the game had it, and
 * `teamEntryDrift` over those stored rows returned inSync=false for all
 * seven. Whatever is left is above the store.
 */
import { expect, test, type Page } from "./fixtures";
import { afterCalls, afterCommand, artifactRow, DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** Slots 2-7, worn and saved alike: a snapshot that leaves a usable slot empty
 *  has a state of its own, and these specs are about slot 1 alone. */
const FILL = { 2: 9012, 3: 9013, 4: 9014, 5: 9015, 6: 9016, 7: 9017 };

/** The team says Kael (hero 60) wears piece 9001 in slot 1. */
const TEAMS = {
  order: ["t1"],
  groups: [],
  teams: {
    t1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { 60: { savedAt: 1, gear: { 1: 9001, ...FILL } } },
      plan: null,
    },
  },
};

/** A dump where Kael wears `worn` in slot 1, at the given family tag. */
function dumpWearing(worn: number, tag: number) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.teams = TEAMS;
  const champs = (d.champions as { champions: Record<string, unknown>[] }).champions;
  champs[0] = { ...champs[0], artifacts: { 1: worn, ...FILL } };
  const vault = d.artifacts as { artifacts: unknown[] };
  d.artifacts = {
    ...vault,
    artifacts: [
      ...vault.artifacts,
      ...Object.entries(FILL).map(([s, id]) => artifactRow(id, Number(s))),
    ],
  };
  d.familyMs = { artifacts: tag, champions: tag, bonuses: tag };
  return d;
}

async function openTeams(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  await expect(page.getByText("CB team").first()).toBeVisible();
}

test("a sync that moves her gear brings Update to life", async ({ page }) => {
  // First load: she wears exactly what the team saved, so Update is dead.
  // After the sync she wears something else, and it must come alive.
  await mockTauri(page, {
    overrides: {
      // Keyed on the SYNC, not on how many reads came first: the app reads
      // the store more than once on its own as the page settles, and a
      // count-based switch raced the first assertion. The app syncs once at
      // start; the press is the second.
      store_get: afterCommand("store_sync", dumpWearing(9001, 1), dumpWearing(9002, 2), 2),
      store_sync: { ...(DEFAULT_RESPONSES.store_sync as object), changed: true },
    },
  });
  await openTeams(page);

  const update = page.getByRole("button", { name: "Update", exact: true }).first();
  await expect(update).toBeDisabled();

  // Sync is the header's sync chip, the way the user reaches it.
  await page.getByTestId("sync-chip").click();
  await expect(update).toBeEnabled();
});

/**
 * The same, but for the sync the app does BY ITSELF — the live poll. It is
 * `quiet`, and a quiet tick only reloads when the backend says the store
 * moved, so this is the path a user actually hits: gear changes in the game,
 * the poll picks it up, and the card must follow without anyone pressing
 * anything.
 */
test("the background poll also brings Update to life", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: afterCalls(1, dumpWearing(9001, 1), dumpWearing(9002, 2)),
      // A quiet tick that DID move the store — the only kind that reloads.
      store_sync: { ...(DEFAULT_RESPONSES.store_sync as object), changed: true },
      // A live game account is what starts the poll at all.
      bridge_account: {
        level: 60,
        total_power: 1,
        has_alliance: false,
        name: "Test Account",
        social_id: "test-social-1",
        alliance_tag: null,
      },
    },
  });
  await openTeams(page);

  const update = page.getByRole("button", { name: "Update", exact: true }).first();
  await expect(update).toBeEnabled({ timeout: 15000 });
});
