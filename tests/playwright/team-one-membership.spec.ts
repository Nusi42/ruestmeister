/**
 * A team has ONE membership, and the Optimizer's team is the Teams page's
 * team the moment it is cued.
 *
 * A team carries two lists of the same members: the gear snapshot the Teams
 * page shows (`entries`) and the plan the queue runs (`plan.members`). They
 * were only ever reconciled one way, once — a plan seeded from the snapshot
 * the first time Team mode met a team. So an ad-hoc team cued on the
 * Optimizer autosaved with NO snapshot at all and showed on the Teams page as
 * an empty team, filling in one member per finished run at best; and a member
 * removed on the Teams page was still run by the queue.
 *
 * Every membership write now goes through `withTeamMembers`, which moves both
 * halves together:
 *
 *   1. Cueing an ad-hoc team saves it WITH a snapshot per member — what she
 *      wears at the press. "Save each best build as saved gear"
 *      stays OFF: the seed records where the team
 *      started, and a run rewriting it is still a thing to ask for.
 *   2. Removing a member on the Teams page drops her from the plan too.
 *   3. Adding one there puts her in the plan too, last in running order,
 *      without touching the snapshots of the members already in it.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { artifactRow, DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { APPLY_PICKS, buildTeam, openSubject, pickTeamNamed, subjectFrame } from "./picker";
import { runSubject } from "./run-subject";

type WrittenTeams = {
  order: string[];
  teams: Record<
    string,
    {
      name: string;
      entries: Record<string, { savedAt: number; gear: Record<string, number> }>;
      plan: { members: { heroId: number }[]; refreshSnapshot?: boolean } | null;
    }
  >;
};

/** The first teams write since the page loaded. */
async function firstTeamsWrite(page: Page): Promise<WrittenTeams> {
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "store_save_teams"))
    .toBe(true);
  const write = (await readInvokeLog(page)).find((c) => c.command === "store_save_teams");
  return write?.args?.teams as WrittenTeams;
}

/** Kael (60) wears piece 9001 in slot 1 and Athel (61) wears 9002 in slot 2
 *  — so a snapshot taken at the press is recognizable. */
const KAEL_GEAR = { "1": 9001 };
const ATHEL_GEAR = { "2": 9002 };

function championRow(id: number, typeId: number, artifacts: Record<string, number>) {
  return {
    id,
    typeId,
    level: 60,
    grade: 6,
    marker: 0,
    reserves: false,
    inStorage: false,
    inReserve: false,
    artifacts,
  };
}

/** The fixture account with both champions DRESSED (a champion's worn gear
 *  is read off her own row), plus what the optimizer needs to run Kael. */
function dressedDump(extra: Record<string, unknown> = {}) {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 2)] },
    champions: {
      champions: [championRow(60, 1001, KAEL_GEAR), championRow(61, 1002, ATHEL_GEAR)],
    },
    bonuses: { heroes: { "60": { base: {}, total: {}, artifacts: {} } } },
    settings: { "60": { ehpPriority: 100 } },
    ui: { lastChampionId: 60 },
    ...extra,
  };
}

test("cueing an ad-hoc team saves it with every member's snapshot as she stands at the press", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dressedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();

  // Saying "A team" and ticking champions IS building the team.
  await buildTeam(page, ["Kael", "Athel"]);
  await runSubject(page);

  const teams = await firstTeamsWrite(page);
  const team = teams.teams[teams.order[0]];
  // The FLAG says it was never named, not the words
  // (the "Unnamed" prefix was dropped, and the fight and the time ARE the
  // name). Asserting the prefix pinned wording the app no longer uses.
  expect(team.unnamed).toBe(true);
  expect(team.name).not.toBe("");
  // Both halves name both members — the Teams page reads the snapshot, so
  // the team is THERE, with its members, the moment it is cued…
  // The running order is the ORDER THE TABLE SHOWS, which sorts by name —
  // Athel (61) before Kael (60), whichever way round the ticks were made.
  expect(team.plan?.members).toMatchObject([{ heroId: 61 }, { heroId: 60 }]);
  expect(team.entries["60"]?.gear).toEqual(KAEL_GEAR);
  expect(team.entries["61"]?.gear).toEqual(ATHEL_GEAR);
  // …and its runs record their winners over that seed: an ad-hoc team
  // starts with the switch ON — the seed is only
  // what the members happened to wear, and better is what was asked for.
  expect(team.plan?.refreshSnapshot).toBe(true);
});

const SAVED_AT = 1_700_000_000_000;

/** A stored team with a PLAN of its own, so "the plan moved too" is a
 *  claim about a real list rather than about a null. */
function teamDump(memberIds: number[]) {
  const gear: Record<number, Record<string, number>> = { 60: KAEL_GEAR, 61: ATHEL_GEAR };
  return dressedDump({
    teams: {
      order: ["t1"],
      teams: {
        t1: {
          id: "t1",
          name: "CB team",
          color: null,
          entries: Object.fromEntries(
            memberIds.map((id) => [String(id), { savedAt: SAVED_AT, gear: gear[id] }]),
          ),
          plan: {
            members: memberIds.map((heroId) => ({ heroId })),
            reserveTop: 1,
            refreshSnapshot: false,
          },
        },
      },
    },
  });
}

async function openTeams(page: Page, memberIds: number[]) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: teamDump(memberIds) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("CB team").first()).toBeVisible();
}

test("removing a member on the Teams page takes her out of the plan too", async ({ page }) => {
  await openTeams(page, [60, 61]);
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  // Cards sort by name: Athel's Remove is the first.
  await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  await acceptConfirm(page, "Remove");

  const teams = await firstTeamsWrite(page);
  const team = teams.teams.t1;
  expect(Object.keys(team.entries)).toEqual(["60"]);
  // A stored member decodes with her link fields, so match on the id.
  expect(team.plan?.members).toHaveLength(1);
  expect(team.plan?.members).toMatchObject([{ heroId: 60 }]);
  // The member who stayed keeps her recorded gear, untouched.
  expect(team.entries["60"]).toMatchObject({ savedAt: SAVED_AT, gear: KAEL_GEAR });
});

test("adding a member on the Teams page puts her in the plan too, last", async ({ page }) => {
  await openTeams(page, [61]);
  await page.getByRole("button", { name: "Add champions…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: "Add to team" }).click();

  const teams = await firstTeamsWrite(page);
  const team = teams.teams.t1;
  expect(team.entries["60"]?.gear).toEqual(KAEL_GEAR);
  expect(team.plan?.members).toHaveLength(2);
  expect(team.plan?.members).toMatchObject([{ heroId: 61 }, { heroId: 60 }]);
  // Joining is not re-saving: Athel's snapshot is the one she had.
  expect(team.entries["61"]).toMatchObject({ savedAt: SAVED_AT, gear: ATHEL_GEAR });
  // A plan the page did not otherwise touch keeps its own switches.
  expect(team.plan?.refreshSnapshot).toBe(false);
});

/** A stored team, already RUN: a locked, finished entry of it sits in the
 *  queue — the state an ad-hoc team is in once its first run has ended.
 *  `unnamed` decides which rule a membership edit follows. */
function ranTeamDump(unnamed: boolean, queued = true) {
  return dressedDump({
    teams: {
      order: ["t1"],
      teams: {
        t1: {
          id: "t1",
          name: "CB team",
          color: null,
          unnamed,
          entries: { "60": { savedAt: SAVED_AT, gear: KAEL_GEAR } },
          plan: { members: [{ heroId: 60 }], reserveTop: 1, refreshSnapshot: false },
        },
      },
    },
    optimizerQueue: queued
      ? {
          entries: [
            {
              id: "a",
              kind: "team",
              state: "done",
              teamId: "t1",
              reserves: true,
              members: { "60": "done" },
              outcomes: { "60": { score: 1, base: 0.5, builds: 1, finishedMs: 1 } },
            },
          ],
          reserved: {},
        }
      : null,
  });
}

test("adding a champion to an UNNAMED team on the Optimizer edits THAT team, and its queue entry runs her", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: ranTeamDump(true) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  // Tick Athel into the team. An UNNAMED team opens on Champions already;
  // the tab is named anyway, so the spec says which
  // list it needs rather than depending on what opened. CB team fields one
  // champion, so the mode seeds on ONE CHAMPION and the team question is
  // asked out loud before the tick.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "A team" }).click();
  await dialog.getByText("Athel", { exact: false }).first().click();
  await dialog.getByRole("button", { name: "New", exact: true }).click();

  // The SAVED team took the edit — both halves — and stayed the subject:
  // no second draft was forked off it. Picking the team already wrote once
  // (it seeds the member's settings copy), so the membership write is the
  // LATEST one, not the first.
  const lastTeamsWrite = async () =>
    (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)?.args
      ?.teams as WrittenTeams | undefined;
  await expect.poll(async () => (await lastTeamsWrite())?.teams.t1.plan?.members.length).toBe(2);
  const teams = (await lastTeamsWrite())!;
  expect(teams.order).toEqual(["t1"]);
  // The member already there keeps her place; the newcomer is appended.
  expect(teams.teams.t1.plan?.members).toMatchObject([{ heroId: 60 }, { heroId: 61 }]);
  expect(teams.teams.t1.entries["61"]?.gear).toEqual(ATHEL_GEAR);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
  await expect(subjectFrame(page).filter({ hasText: "Unnamed team" })).toHaveCount(0);

  // Optimize again: the team's OWN entry is re-run in place — it reads the
  // stored plan, so it now runs her too — rather than a second team cued.
  await runSubject(page);
  await expect
    .poll(async () => {
      const writes = (await readInvokeLog(page)).filter(
        (c) => c.command === "store_save_optimizer_queue",
      );
      const last = writes.at(-1)?.args?.queue as
        { entries: { id: string; kind: string; teamId?: string; state: string }[] } | undefined;
      return last?.entries.filter((e) => e.kind === "team").map((e) => [e.id, e.teamId]);
    })
    .toEqual([["a", "t1"]]);
});

test("adding a champion to a NAMED team forks a draft; the named team is untouched", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: ranTeamDump(false, false) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "A team" }).click();
  await dialog.getByText("Athel", { exact: false }).first().click();
  // The press only says WHAT IT DOES: ticked champions
  // become a team, so it is "New". A name is a promise, so what it makes here
  // is a FORK — which the store writes below are the witness for, not the
  // label.
  await dialog.getByRole("button", { name: "New", exact: true }).click();

  // The screen is about a DRAFT now, holding both champions — the member the
  // named team already had keeps her place, and the newcomer is appended.
  await expect(subjectFrame(page).filter({ hasText: "Unnamed team" })).toBeVisible();
  await expect(page.locator("button[aria-pressed]").filter({ hasText: /^Athel$/ })).toBeVisible();
  // …and Optimize stores that draft as an UNNAMED team beside the named
  // one, whose members never moved.
  await runSubject(page);
  await expect
    .poll(async () => {
      const last = (await readInvokeLog(page))
        .filter((c) => c.command === "store_save_teams")
        .at(-1)?.args?.teams as WrittenTeams | undefined;
      return last?.order.length;
    })
    .toBe(2);
  const teams = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)!
    .args.teams as WrittenTeams & { teams: Record<string, { unnamed?: boolean }> };
  expect(teams.teams.t1.plan?.members).toHaveLength(1);
  const fresh = teams.order.find((id) => id !== "t1")!;
  expect(teams.teams[fresh].unnamed).toBe(true);
  expect(teams.teams[fresh].plan?.members).toMatchObject([{ heroId: 60 }, { heroId: 61 }]);
});

/** NARROWING BELOW TWO ends the team, whatever kind it is.
 *  Picking one champion in the picker means "work on her", so
 *  the page must land in single-champion mode with her selected. An unnamed
 *  team used to take that edit in place and stay the subject, which left the
 *  page in team mode over a one-member team. */
test("narrowing an UNNAMED team to one champion returns to single-champion mode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  // The team holds BOTH champions, so clearing down to one is a narrowing.
  await mockTauri(page, {
    overrides: {
      store_get: dressedDump({
        teams: {
          order: ["t1"],
          teams: {
            t1: {
              id: "t1",
              name: "CB team",
              color: null,
              unnamed: true,
              entries: {
                "60": { savedAt: SAVED_AT, gear: KAEL_GEAR },
                "61": { savedAt: SAVED_AT, gear: ATHEL_GEAR },
              },
              plan: {
                members: [{ heroId: 60 }, { heroId: 61 }],
                reserveTop: 1,
                refreshSnapshot: false,
              },
            },
          },
        },
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  // Say ONE CHAMPION and click her — the gesture the report describes, now
  // that the dialog asks which question it is answering.
  // A click REPLACES in that mode, so the team's two ticks
  // become Athel's one.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "One champion" }).click();
  await dialog.getByText("Athel", { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();

  // The subject is no longer a team: single-champion mode, Athel selected,
  // and a dead Team setup tab (one champion is not a team).
  // The merged control names the team when there is one, so its absence is
  // what says there is none.
  await expect(subjectFrame(page).filter({ hasText: /team/i })).toHaveCount(0);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Team" })).toBeDisabled();
  // The champion who survived the narrowing is the one on screen — picking
  // her is what the gesture was FOR.
  await expect(subjectFrame(page).getByRole("img", { name: "Athel", exact: true })).toBeVisible();
  // The stored team kept the membership it had — a change of subject, not a
  // deletion, so going back to it finds both members.
  const lastTeams = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_teams")
    .at(-1)?.args?.teams as WrittenTeams | undefined;
  if (lastTeams) expect(lastTeams.teams.t1.plan?.members).toHaveLength(2);
});
