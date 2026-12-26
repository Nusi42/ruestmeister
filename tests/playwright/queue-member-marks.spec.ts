/**
 * A team member's STATE, as a mark rather than a word.
 *
 * The four states used to be spelled out — "waiting", "done", "failed",
 * "skipped" — one lowercase word per member, in a lane already shared with a
 * name and a gain. What this pins:
 *
 *  - each state renders its own glyph, and each glyph NAMES itself, so
 *    nothing is lost to a screen reader by the swap;
 *  - no state word survives on the member rows;
 * The LIVE state (a spinning mark, reduced-motion-guarded) is deliberately
 * not pinned here: it needs the runner actually on that member, which is a
 * live-search harness this file does not have. It is the one state a reader
 * should check by eye.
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
  // Every member weights a stat, so a waiting one waits to search. Member 63
  // is left without one on purpose: the last test reads her mark.
  dump.settings = {
    "60": { ehpPriority: 100 },
    "61": { ehpPriority: 100 },
    "62": { ehpPriority: 100 },
  };
  // On the queued team, so the screen's subject makes no draft row.
  dump.ui = { lastChampionId: 60, lastTeamId: "p1" };
  dump.teams = TEAMS;
  dump.optimizerQueue = { entries: [entry], reserved: {} };
  return dump;
}

const MIXED = {
  id: "t",
  kind: "team",
  state: "waiting",
  teamId: "p1",
  reserves: true,
  members: { "60": "done", "61": "failed", "62": "waiting", "63": "skipped" },
  outcomes: { "60": { score: 1124, base: 1000, builds: 40, finishedMs: 1 } },
};

test("each member state is a named mark, and no state word is left", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dumpWith(MIXED) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // A team waiting in the queue is already open.
  await expect(page.getByRole("button", { name: "Hide members" })).toBeVisible();

  for (const name of [
    "Done",
    "Failed — can be run again",
    "Waiting its turn",
    "Set aside — does not run next time",
  ]) {
    await expect(page.getByRole("img", { name })).toHaveCount(1);
  }
  // The fixture stores the OLD shape, where set aside was a member
  // STATE; the loader reads it back as the tick being off. Five ticks: the
  // entry's, then one per member in plan order — the fourth member's is off.
  const ticks = page.getByRole("checkbox", { name: "Runs next time" });
  await expect(ticks).toHaveCount(5);
  await expect(ticks.nth(4)).not.toBeChecked();
  await expect(ticks.nth(1)).toBeChecked();
  // The words are gone from the rows — the mark is the whole statement.
  await expect(page.getByText(/^(waiting|skipped|failed)$/)).toHaveCount(0);
  // The gain still rides beside the done member: the mark replaced the state
  // word, never the number the run produced.
  await expect(page.getByText("+12.4%")).toBeVisible();
});

// A member with no stat weighted does not search: she keeps what she wears
// and her team-mates leave it alone. The mark says so,
// whether her turn has come yet or not.
test("a member with no stat weighted keeps the gear they wear", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  const entry = {
    ...MIXED,
    members: { "60": "done", "61": "failed", "62": "waiting", "63": "waiting" },
  };
  await mockTauri(page, { overrides: { store_get: dumpWith(entry) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // A team waiting in the queue is already open.
  await expect(page.getByRole("button", { name: "Hide members" })).toBeVisible();

  await expect(page.getByRole("img", { name: /^Keeps the gear they wear/ })).toHaveCount(1);
  await expect(page.getByRole("img", { name: "Waiting its turn" })).toHaveCount(1);
});
