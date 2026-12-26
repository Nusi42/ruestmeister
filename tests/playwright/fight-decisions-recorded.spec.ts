/**
 * A fight opened from the ARCHIVE still says who fought it and why.
 *
 * The plan's and the aim's lines used to live only in the run in flight
 * (`BattleRun.decisions`, in memory), and the team only while that run was
 * playing. So reopening a recorded fight showed a bare move list that could
 * not even name the team — the record design's whole point, missing
 * (BACKLOG B0 b+i). The recorder cannot know either fact by itself: it watches
 * the engine, while the team and the reasoning belong to the app driving it.
 *
 * Now the runner tags both onto the recording, and the page prefers the live
 * run only while it is actually playing. This is the read half of that: no run
 * in flight, everything on screen comes off the record.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

const SENNA = 8730;

function unit(id: number, typeId: number, name: string, ownerId: number) {
  return {
    slot: id,
    id,
    name,
    short_name: name,
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: ownerId,
    hp: 10_000,
    damage_taken: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 200 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

const BATTLE = {
  in_battle: true,
  current_round: 1,
  current_turn: 2,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, SENNA, "Senna Amberheart", 0)] },
    { index: 1, is_player: false, units: [unit(9, 5000, "Chimera", 1)] },
  ],
};

const QUIET = {
  targetName: null,
  targetTypeId: 0,
  skipped: false,
  deltas: [],
  credits: [],
  applied: [],
  expired: [],
  deaths: [],
};

const HISTORY = [
  {
    index: 0,
    turn: 1,
    round: 1,
    actorTypeId: SENNA,
    actorName: "Senna Amberheart",
    actorIsPlayer: true,
    actorId: 1,
    actorOwnerId: 0,
    skillTypeId: 87301,
    actorKit: [[87301, "Slash"]],
    ...QUIET,
  },
  {
    index: 1,
    turn: 2,
    round: 1,
    actorTypeId: SENNA,
    actorName: "Senna Amberheart",
    actorIsPlayer: true,
    actorId: 1,
    actorOwnerId: 0,
    skillTypeId: 87301,
    actorKit: [[87301, "Slash"]],
    ...QUIET,
  },
  {
    index: 2,
    turn: 3,
    round: 1,
    actorTypeId: SENNA,
    actorName: "Senna Amberheart",
    actorIsPlayer: true,
    actorId: 1,
    actorOwnerId: 0,
    skillTypeId: 87301,
    actorKit: [[87301, "Slash"]],
    ...QUIET,
  },
];

/** What the plan decided, as the runner tagged it onto the recording. */
const DECISIONS = {
  // Turn 1 went as planned; on turn 2 the plan wanted another skill.
  1: { kind: "cast", skill: "A1", target: "Chimera", fired: true },
  2: { kind: "cast", skill: "A2", target: "Chimera", fired: true },
  3: { kind: "nothingFired", fired: false },
};

test("a recorded fight keeps the plan's lines and the team that fought it", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false, teams: [] },
      recorder_fights: [
        {
          index: 0,
          started_ms: 1,
          turns: HISTORY.length,
          opponent: "Chimera",
        },
      ],
      // Tagged when the app played this fight — no run is in flight now.
      recorder_decisions: DECISIONS,
      recorder_timeline: HISTORY.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  // The reasoning is on screen with no run in flight — before the tag it
  // was simply absent here.
  const line = page.getByText("Another skill was cast instead.");
  await expect(line).toHaveCount(1);
  await expect(line).toHaveText(
    /Planned: .?A2.? on .?Chimera.?\. Another skill was cast instead\./,
  );
  // The skill and the target look like names, the words around them do not.
  const color = (l: typeof line) => l.evaluate((el) => getComputedStyle(el).color);
  for (const name of ["A2", "Chimera"]) {
    const mark = line.getByText(name, { exact: true });
    await expect(mark).toHaveCSS("font-weight", "600");
    expect(await color(mark)).not.toBe(await color(line));
  }
  // A turn the plan left to Auto wears the circled A, not a line.
  await expect(
    page.getByRole("img", {
      name: "No skill priority could fire this turn. The app uses Auto for it.",
    }),
  ).toBeVisible();
  // A move that went as planned is said once, by its own row.
  await expect(page.getByText("plan: A1 @ Chimera")).toHaveCount(0);
});

test("a fight the app only watched shows no decisions rather than someone else's", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false, teams: [] },
      // No tag: the user played this one themselves.
      recorder_fights: [{ index: 0, started_ms: 1, turns: HISTORY.length, opponent: "Chimera" }],
      recorder_timeline: HISTORY.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  // The moves are there; the reasoning is not, and nothing is invented.
  await expect(page.getByText("A1", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Another skill was cast instead.")).toHaveCount(0);
});

test("a give-up note is short when it landed and gives a reason only when it did not", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false, teams: [] },
      recorder_fights: [{ index: 0, started_ms: 1, turns: HISTORY.length, opponent: "Chimera" }],
      recorder_decisions: {
        1: { kind: "battleGoalGiveUp", rule: "hp < 10%", fired: true },
        2: {
          kind: "aheadGiveUp",
          detail: { key: "backend.giveUpStillUp", params: { seconds: "6" } },
          fired: true,
        },
      },
      recorder_timeline: HISTORY.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await expect(page.getByText("The goal rule hp < 10% was met. The app gives up.")).toHaveCount(1);
  // Said once: the refused one names its reason and no more "gives up".
  const missed = page.getByText("Pre-played, the goal would not be met. Giving up failed.");
  await expect(missed).toHaveText(/The battle still ran 6 seconds later/);
  await expect(missed).not.toContainText("The app gives up");
});
