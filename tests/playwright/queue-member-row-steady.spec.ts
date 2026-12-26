/**
 * A member row's HEIGHT does not move as the run passes through it.
 *
 * The rows carry controls that come and go with the state — a skip press
 * while there is something to skip, an "open its results" chevron once there
 * is a result, nothing for a failed row — and a gain that appears only when
 * one exists. Drawn as optional siblings, every one of those swaps
 * re-measured the row and shifted every line below it, so a running team
 * twitched its whole card each time a member settled.
 *
 * What this pins: the four states differ in what they DRAW and not in what
 * they OCCUPY. It is measured rather than described because the failure was
 * a handful of pixels per row — invisible in a screenshot, obvious as motion.
 */
import { expect, test } from "./fixtures";
import { mockTauri, DEFAULT_RESPONSES } from "./tauri-mock";

const TEAMS = {
  order: ["p1"],
  teams: {
    p1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
      plan: {
        members: [{ heroId: 60 }, { heroId: 61 }, { heroId: 62 }, { heroId: 63 }],
      },
    },
  },
};

function dumpWith(entry: Record<string, unknown>) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  // Every member weights a stat, so the waiting one waits to search.
  dump.settings = {
    "60": { ehpPriority: 100 },
    "61": { ehpPriority: 100 },
    "62": { ehpPriority: 100 },
  };
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  dump.optimizerQueue = { entries: [entry], reserved: {} };
  return dump;
}

/** One of each state, so the four rows are directly comparable in one pass:
 *  done (a gain), failed, waiting and set aside (the old stored
 *  shape, read back as the tick being off). */
const MIXED = {
  id: "t",
  kind: "team",
  state: "waiting",
  teamId: "p1",
  locked: true,
  members: { "60": "done", "61": "failed", "62": "waiting", "63": "skipped" },
  outcomes: { "60": { score: 1124, base: 1000, builds: 40, finishedMs: 1 } },
};

test("every member state occupies the same height, whatever it draws", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dumpWith(MIXED) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // A team waiting in the queue is already open.
  await expect(page.getByRole("button", { name: "Hide members" })).toBeVisible();

  // Anchor on the marks: one per member row, and the row is their box.
  const marks = [
    "Done",
    "Failed — can be run again",
    "Waiting its turn",
    "Set aside — does not run next time",
  ];
  const heights: number[] = [];
  for (const name of marks) {
    // The mark sits in its hover anchor (1) inside the member row (2).
    const row = page.getByRole("img", { name }).locator("xpath=ancestor::*[2]");
    // LAST: the screen's draft sits in Solo, above the gear group's team, and
    // its own row shows a "Waiting its turn" mark of its own.
    const box = await row.last().boundingBox();
    expect(box).not.toBeNull();
    heights.push(box!.height);
  }
  // The done row carries a gain AND a chevron; the failed row carries
  // neither. If the layout reserves nothing, those two differ.
  for (const h of heights) expect(h).toBeCloseTo(heights[0], 0);
});
