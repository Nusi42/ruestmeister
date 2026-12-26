/**
 * The upgrade run's list FOLLOWS the piece being upgraded:
 * a run over more pieces than the panel shows at once must keep
 * the card in flight in view as it advances, not leave the user staring at
 * the first screenful while the run works somewhere below it.
 *
 * The grid is VIRTUALIZED — a card scrolled out of its window is not in the
 * page at all — so following cannot be a query for the card's element; the
 * grid itself has to scroll its own box to the row that holds the piece.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test } from "./fixtures";
import { afterCalls, DEFAULT_RESPONSES, mockTauri, slow } from "./tauri-mock";

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** Enough pieces that the run panel's list scrolls several screens. */
const PIECES = 60;

/** The default vault, its first piece cloned into PIECES upgradable copies
 *  (made-up ids, level 4 — under the run's default target of 12). */
function manyLowPieces(): Record<string, unknown> {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  const vault = dump.artifacts as { artifacts: Record<string, unknown>[] };
  const model = vault.artifacts[0];
  vault.artifacts = Array.from({ length: PIECES }, (_, i) => ({
    ...structuredClone(model),
    id: 20001 + i,
    level: 4,
  }));
  dump.tags = {};
  return dump;
}

const DONE = {
  artifactId: 20001,
  levelBefore: 4,
  levelAfter: 12,
  silver: 1200,
  chance: null,
  upgraded: true,
};

test("the run's list keeps the piece being upgraded in view", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      store_get: manyLowPieces(),
      // Every piece but the last lands at once; the last one stays in
      // flight, so the run is caught working at the far end of the list.
      upgrade_piece: afterCalls(PIECES - 1, DONE, slow(DONE)),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText(`${PIECES} pieces`)).toBeVisible();

  await page.getByRole("button", { name: "Upgrade…" }).click();
  const run = page.getByRole("dialog").filter({ hasText: "Upgrade run" }).first();
  await expect(run.getByText(`${PIECES} in run`)).toBeVisible();
  await run.getByRole("button", { name: "Upgrade", exact: true }).click();

  // The run is on its last piece…
  await expect(run.getByText(`${PIECES - 1} of ${PIECES} done`)).toBeVisible();
  // …and that piece's card is on screen, wearing the in-flight band.
  const live = run.getByText("Upgrading…", { exact: true });
  await expect(live).toBeInViewport();
});

/** Scrolling away is the user's call: the list stops following, the pill
 *  points at the piece in flight, and pressing it brings the piece back. */
test("scrolling away stops the follow; the pill brings the piece back", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      store_get: manyLowPieces(),
      // The first piece stays in flight for the whole test.
      upgrade_piece: slow(DONE),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText(`${PIECES} pieces`)).toBeVisible();
  await page.getByRole("button", { name: "Upgrade…" }).click();
  const run = page.getByRole("dialog").filter({ hasText: "Upgrade run" }).first();
  await run.getByRole("button", { name: "Upgrade", exact: true }).click();

  const live = run.getByText("Upgrading…", { exact: true });
  await expect(live).toBeInViewport();
  const pill = run.getByRole("button", { name: "Scroll to what is being changed now" });
  await expect(pill).toHaveCount(0);

  // The user wheels down the list, well past the first rows.
  await live.hover();
  await page.mouse.wheel(0, 3000);
  await expect(live).not.toBeInViewport();
  await expect(pill).toBeVisible();

  await pill.click();
  await expect(live).toBeInViewport();
  await expect(pill).toHaveCount(0);
});
