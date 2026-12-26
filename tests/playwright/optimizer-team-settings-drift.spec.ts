/**
 * The Results settings warning ("The settings changed since this run — re-run
 * to match.") on a TEAM MEMBER.
 *
 * A linked member does not run her own document: the queue lays the team's
 * shared scenario over it (`resolveSettings` → `mergeTeamSettings`) and runs
 * THAT, so the stored run carries the merged fight. Her panels render the
 * same overlay (`shownSettings`) for exactly that reason — what a member's
 * tabs show and what her run uses cannot come apart.
 *
 * The staleness check was the one reader that still compared against her bare
 * document. So every linked member whose team enemy differed from her own
 * card was declared stale the instant her run landed — on a run nobody had
 * touched, with the warning sitting over results that were seconds old (user
 * report: pressed Optimize, second champion of the queue said it immediately).
 *
 * The leader usually hides it: her private card tends to already match the
 * team's, so the merge is a no-op and only the members after her show it.
 * This spec therefore checks the member whose own enemy DIFFERS.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, teamOf } from "./tauri-mock";
import { subjectFrame, pickTeamNamed } from "./picker";

const SETTINGS_WARNING = /settings changed since/i;

/** An enemy stated in FULL — `decodeTeamPlan` completes a plan's enemy from
 *  `UNAIMED_ENEMY`, so a half-written one here would differ from the run's
 *  copy on the fields the decode filled and this spec would be measuring the
 *  fixture rather than the fix. Every field the decode would supply is
 *  therefore spelled out. */
function enemy(over: Record<string, unknown>) {
  return {
    dungeon: false,
    defDestroyed: 0,
    cruelty: 0,
    hpFrac: 1,
    hp: 0,
    def: 0,
    atk: 0,
    spd: 0,
    res: 0,
    acc: 0,
    level: 60,
    kind: null,
    ignoreDef: 0,
    maxHpCap: null,
    maxHpCapFlat: null,
    ...over,
  };
}

/** The team's shared fight — what a LINKED member actually runs. `kind` is a
 *  NAME, not an index (`EnemyKind`). */
const TEAM_ENEMY = enemy({ def: 3000, atk: 5000, spd: 250, res: 100, kind: "boss" });

/** Athel's OWN enemy card, deliberately unlike the team's. While she is
 *  linked this is overwritten at read AND at run time, so it must not make
 *  her run look stale. */
const HER_ENEMY = enemy({ def: 1000, atk: 1000, spd: 150, kind: "wave" });

/** Her setup as the TEAM holds it, plus the shared enemy laid over it — the
 *  settings the queue ran with, and so the settings her run stores. */
const HER_SETUP = {
  ehpPriority: 100,
  form: 0,
  damage: { priority: 0, skillTypeId: null, enemy: HER_ENEMY },
};
const RAN_WITH = {
  ...HER_SETUP,
  damage: { ...HER_SETUP.damage, enemy: TEAM_ENEMY },
};

const TEAMS = {
  order: ["t1"],
  teams: {
    t1: teamOf([60, 61], {
      name: "CB team",
      // No place: `RAN_WITH` states the whole fight, and a place would add
      // to the team's enemy what the stored run never held.
      battle: { place: null },
      plan: {
        members: [
          { heroId: 60, presetId: null, settings: null, linkedAura: true, linkedEnemy: true },
          {
            heroId: 61,
            presetId: null,
            settings: HER_SETUP,
            linkedAura: true,
            linkedEnemy: true,
          },
        ],
        enemy: TEAM_ENEMY,
        context: null,
        reserveTop: 1,
        autoEquip: false,
        tagId: null,
        autoTagOn: false,
        refreshSnapshot: false,
      },
    }),
  },
};

/** A finished run for Athel (61), scored with `settings`. Gear is pinned
 *  unmoved, so any warning on screen is the settings one. */
function runFor(settings: unknown) {
  return {
    championId: 61,
    builds: [
      { score: 1, totals: [7000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [], sets: [], damage: null },
    ],
    survival: false,
    damageRun: false,
    complete: true,
    stoppedConverged: false,
    currentDamage: null,
    currentScore: 0.5,
    settings,
    finishedMs: 1_700_000_000_000,
    elapsedSeconds: 12,
    gearChangedMs: 1,
    poolPieces: 2,
  };
}

async function openMemberResults(page: Page, ranWith: unknown) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: {
      "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} },
      "61": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} },
    },
  };
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  dump.runs = { 61: runFor(ranWith) };
  // Her own document holds her own enemy — the value the check used to
  // compare against, and the whole reason the false warning appeared.
  dump.settings = { 61: HER_SETUP };
  dump.lastSyncMs = 1_700_000_600_000;
  dump.familyMs = { artifacts: 1, champions: 1, bonuses: 1 };

  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  // Pick the team, then put the SECOND member on screen.
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
  await page.getByRole("button", { name: "Athel Athel", exact: true }).click();

  await page.getByRole("tab", { name: /^Results/ }).click();
  // Wait on the provenance line, so an absent warning is proven, not early.
  await expect(page.getByText(/^Ran /)).toBeVisible();
}

test("a linked member's own run does not read as stale", async ({ page }) => {
  // THE REGRESSION. Her run stored the merged fight (team enemy), her own
  // document holds hers, and nobody has edited anything. The two differ only
  // by the overlay the run itself applied — that is not a change.
  await openMemberResults(page, RAN_WITH);
  await expect(page.getByText(SETTINGS_WARNING)).toHaveCount(0);
});

test("a linked member whose settings really did change still warns", async ({ page }) => {
  // The other direction, so the fix cannot be "never warn on a team": a run
  // scored with a different eHP priority is genuinely stale, merge or not.
  await openMemberResults(page, { ...RAN_WITH, ehpPriority: 0 });
  await expect(page.getByText(SETTINGS_WARNING)).toBeVisible();
});
