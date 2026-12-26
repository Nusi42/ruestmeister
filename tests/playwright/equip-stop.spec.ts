/**
 * Stopping a batch equip mid-walk (the dialog held
 * the user hostage once Equip was pressed — Cancel greyed out, no way off).
 *
 * A BATCH's Equip button becomes Stop while the walk writes, the way the
 * upgrade run's Start does. It is checked BETWEEN batch calls (8 champions
 * each): the call already in flight finishes (the game is moving those
 * loadouts and cannot recall them), and everyone after it is left alone — which lands in the same state a mid-walk failure does,
 * so "Check and resume" picks the batch back up. A FAILURE names its reason
 * in an alert (nothing else carries the game's own words); a stop the user
 * pressed does not. A single target has nothing
 * to spare and keeps "Equipping…".
 */
import { expect, test } from "./fixtures";
import { BACKEND_MSG } from "../../src/appMessages";
import {
  artifactRow,
  championRow,
  DEFAULT_RESPONSES,
  mockTauri,
  readInvokeLog,
  slow,
} from "./tauri-mock";

/** Kael (60) wears #9001 and Athel (61) wears #9002; the team says the two
 *  should be the other way round — BOTH members drift, so the batch has two
 *  champions to walk and a stop between them is observable. */
function swappedDump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 1)] },
    champions: {
      champions: [championRow(60, 1001, { "1": 9001 }), championRow(61, 1002, { "1": 9002 })],
    },
    teams: {
      order: ["t1"],
      teams: {
        t1: {
          name: "CB team",
          color: "#4e9af1",
          entries: {
            "60": { savedAt: 1, gear: { "1": 9002 } },
            "61": { savedAt: 1, gear: { "1": 9001 } },
          },
        },
      },
    },
  };
}

const step = (artifactId: number, fromHero: number) => ({
  slot: 1,
  artifactId,
  displaced: 0,
  fromHero,
  action: "equip",
  done: false,
  error: null,
});

/** 26 champions (100…125), each wearing #9100+i, saved to wear the NEXT
 *  one's piece — every member drifts, so the batch spans two calls (25 + 1)
 *  and a stop between them is observable. */
const RING = 26;
const ringIds = Array.from({ length: RING }, (_, i) => 100 + i);
const ringPiece = (i: number) => 9100 + (i % RING);
function ringDump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: ringIds.map((_, i) => artifactRow(ringPiece(i), 1)) },
    champions: {
      champions: ringIds.map((id, i) => championRow(id, 1001 + i, { "1": ringPiece(i) })),
    },
    teams: {
      order: ["t1"],
      teams: {
        t1: {
          name: "CB team",
          color: "#4e9af1",
          entries: Object.fromEntries(
            ringIds.map((id, i) => [String(id), { savedAt: 1, gear: { "1": ringPiece(i + 1) } }]),
          ),
        },
      },
    },
  };
}
const ringRow = (i: number, planned: boolean) => ({
  heroId: ringIds[i],
  outcome: {
    planned,
    route: "bulk",
    steps: [{ ...step(ringPiece(i + 1), ringIds[(i + 1) % RING]!), done: !planned }],
  },
  error: null,
});

test("Stop ends the walk between batch calls and offers to resume", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: ringDump(),
      preview_equip_batch: ringIds.map((_, i) => ringRow(i, true)),
      // Slow enough that Stop is pressed with the FIRST call still in flight
      // — the case the fix is about.
      // Answers for all 26: the call asks for whichever 8 come first, and
      // a row for a champion it did not ask about is never read.
      execute_equip_batch: slow(
        ringIds.map((_, i) => ringRow(i, false)),
        1500,
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();

  await page.getByRole("button", { name: "Equip team" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(`${RING} pieces would move across ${RING} champions`, { exact: false }),
  ).toBeVisible();

  await dialog.getByRole("button", { name: "Equip", exact: true }).click();

  // The confirm verb became Stop — one button in one place, and it is the
  // way out while Cancel is (rightly) shut: the dialog IS the walk.
  const stop = dialog.getByRole("button", { name: "Stop", exact: true });
  await expect(stop).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await stop.click();
  // The call in flight is still being written, and the verb says so.
  await expect(dialog.getByRole("button", { name: "Stopping…" })).toBeDisabled();

  // It lands; the last champion is never written. The stop says nothing
  // about itself — the user pressed it, and the resume verb is the only thing
  // left to offer. An alert here would be the dialog
  // explaining the user to themselves.
  await expect(dialog.getByRole("button", { name: "Check and resume" })).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  // ONE write, for the call that was in flight — its 8 champions; the
  // other 18 were never touched.
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "execute_equip_batch");
  expect(writes.length).toBe(1);
  expect((writes[0]!.args.targets as unknown[]).length).toBe(8);

  // ...and with the walk over, the dialog can be left.
  await expect(dialog.getByRole("button", { name: "Close" })).toBeEnabled();
});

test("a champion the backend could not plan says why in the catalog's words", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: swappedDump(),
      preview_equip_batch: [
        { heroId: 60, outcome: null, error: JSON.stringify({ key: BACKEND_MSG.EQUIP_NO_PIECES }) },
        {
          heroId: 61,
          outcome: { planned: true, route: "bulk", steps: [step(9001, 60)] },
          error: null,
        },
      ],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Equip team" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("no gear to equip", { exact: false })).toBeVisible();
  await expect(dialog.getByText('"key"', { exact: false })).toHaveCount(0);
});

/** Where the walk is can always be read: the strip
 *  under the title counts it, and once the list scrolls off the champions in
 *  flight a Now pill floats over it and brings them back. */
test("the Now pill brings the walk back after the list scrolled away", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: ringDump(),
      preview_equip_batch: ringIds.map((_, i) => ringRow(i, true)),
      execute_equip_batch: slow(
        ringIds.map((_, i) => ringRow(i, false)),
        20_000,
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Equip team" }).click();
  const dialog = page.getByRole("dialog");
  // The strip is there before anything runs.
  await expect(dialog.getByText(`0 of ${RING} done`)).toBeVisible();
  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Stop", exact: true })).toBeEnabled();

  const pill = dialog.getByRole("button", { name: "Scroll to what is being changed now" });
  await expect(pill).toHaveCount(0);
  // Scroll to the bottom: the first champions of the call in flight leave
  // the view above, and the pill points up at them.
  await dialog.locator('[data-zone="middle"]').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(pill).toBeVisible();
  await expect(pill).toContainText("↑");
  await pill.click();
  await expect(pill).toHaveCount(0);
});

/** Tools on the result at the left edge, the way out at the right — and
 *  nothing left floating mid-footer once Cancel has gone (Tag stood alone in the middle of a finished walk). */
test("a finished walk keeps Tag at the left edge and Close at the right", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: swappedDump(),
      preview_equip_batch: [
        {
          heroId: 60,
          outcome: { planned: true, route: "bulk", steps: [step(9002, 61)] },
          error: null,
        },
        {
          heroId: 61,
          outcome: { planned: true, route: "bulk", steps: [step(9001, 60)] },
          error: null,
        },
      ],
      execute_equip: { planned: false, route: "bulk", steps: [{ ...step(9002, 61), done: true }] },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Equip team" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  const close = dialog.getByRole("button", { name: "Close" });
  await expect(close).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);

  const box = (await dialog.boundingBox())!;
  const tag = (await dialog.getByRole("button", { name: "Tag", exact: true }).boundingBox())!;
  const shut = (await close.boundingBox())!;
  // Within the dialog's own padding of each edge, nowhere near the middle.
  expect(tag.x - box.x).toBeLessThan(box.width / 8);
  expect(box.x + box.width - (shut.x + shut.width)).toBeLessThan(box.width / 8);
});
