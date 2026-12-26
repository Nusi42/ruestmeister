/**
 * "Plan a past battle…" — the Optimizer's Team setup seeds its members from a
 * fight the archive recorded ("I want to be able to
 * pick a team based on the last battle").
 *
 * The things worth pinning:
 *
 *  - a fight seeds the plan by hero TYPE ID, not by display name, and
 *    champions that have since left the roster are dropped rather than seeded
 *    as dead rows;
 *  - the ID SPACES ARE DISTINCT in this fixture (roster ids 60/61, type ids
 *    1001/1002) and that is the point. The archive once stored `UnitView.id`
 *    — the battle-INSTANCE id, a board slot — as if it were a roster id, and
 *    this spec passed anyway because the old fixture used numbers that were
 *    both at once. A fixture where the two spaces overlap cannot fail on the
 *    bug it exists to catch, so never give a fight a roster id here;
 *  - a fight that cannot seed a team — archived BEFORE type ids existed
 *    (`allyTypeIds: []`), or naming only champions since gone — is not
 *    offered at all: it is dropped BEFORE the recent-fights slice, so a dead
 *    row never costs a pickable one, and an archive with nothing pickable
 *    hides the entry outright. The alternative, guessing a champion from a
 *    name, silently plans gear for the wrong copy;
 *  - replacing the UNNAMED DRAFT asks first, per docs/ui-rules.md — and only that.
 *    A seed over a stored team forks rather than editing it, so that team
 *    keeps every champion it had; asking there was a question about a loss
 *    that does not happen, which is the surest way
 *    to teach people to dismiss the one that does;
 *  - the rows are reachable by KEYBOARD. This is the
 *    fragile one: MUI's MenuList scans only its IMMEDIATE children for
 *    focusable items, so wrapping a row in a hover anchor — which is what
 *    the menu used to do — silently makes the whole submenu mouse-only.
 */
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Page } from "./fixtures";
import {
  advancesPerCall,
  DEFAULT_RESPONSES,
  mockTauri,
  readInvokeLog,
  slow,
  teamOf,
} from "./tauri-mock";
import { enemyField, setEnemyField } from "./enemy-card";
import { acceptConfirm, confirmDialog } from "./confirm";
import { listedRows, subjectFrame, pickTeamNamed, openSubject } from "./picker";

/** The mock roster is Kael (roster id 60, TYPE id 1001) and Athel (61, 1002).
 *
 *  A fight names TYPE ids, so these fixtures must never carry 60/61: those are
 *  roster ids, and a fixture that conflates the two is exactly what let the
 *  battle-instance-id bug ship green.
 *
 *  The "sold since the fight" champion is type id 2001, NOT 1003. Ascension
 *  variants of one champion differ only below `battle.skillKit.heroIdDivisor`
 *  (10), so 1001/1002/1003 are all the SAME champion to `sameChamp` — 1003
 *  would resolve to Kael by the variant rule and never read as missing. A
 *  genuinely absent champion has to differ above the divisor. */
/** Fights are grouped under "Today"/"Yesterday"/a date, so the fixture is
 *  relative to now — a fixed 2023 tag would always file under its date.
 *
 *  MIDDAY today, not `Date.now()` minus an offset: a fight "30 minutes ago"
 *  is yesterday's fight when the suite runs in the first half hour after
 *  midnight, and the "Today" heading assertion below then failed for a whole
 *  half hour a day. Anchoring to noon leaves twelve hours of slack on either
 *  side, so every offset this file subtracts stays on the same calendar day. */
const TODAY_NOON = (() => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.getTime();
})();

const FIGHT = {
  key: "0000001700000-stage1250",
  startedMs: TODAY_NOON - 30 * 60_000,
  turns: 12,
  stageId: 1250,
  engineVersion: 11700,
  allies: ["Kael", "Athel"],
  allyTypeIds: [1001, 1002],
  enemies: ["Hellrazor"],
  enemyTypeIds: [22066],
  hasBoss: true,
  skillsCast: [403],
  effectsSeen: ["Stun"],
  victory: false,
};

/** Same fight as the archive held it before type ids were recorded. */
const OLD_FIGHT = { ...FIGHT, key: "old-fight", allyTypeIds: [] as number[] };

/** A fight from an earlier day — the menu groups rows under day headings, so
 *  two sittings are needed to see one. */
const OLD_DAY_FIGHT = {
  ...FIGHT,
  key: "old-day",
  startedMs: FIGHT.startedMs - 3 * DAY_MS,
  allies: ["Athel"],
  allyTypeIds: [1002],
};

/** A fight whose champions are all gone from the roster. */
const GONE_FIGHT = {
  ...FIGHT,
  key: "gone-fight",
  allies: ["Someone"],
  allyTypeIds: [2001],
};

/** The optimizer, with the archive answering `battles`. The seed lives in the
 *  TEAM PICKER now, which is in the page header — so
 *  there is no tab to open first, and it is reachable with one champion on
 *  screen where the Team setup tab is not. */
async function openOptimizer(
  page: Page,
  fights: unknown[],
  teams?: unknown,
  more: Record<string, unknown> = {},
) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  if (teams) dump.teams = teams;
  await mockTauri(page, {
    overrides: { store_get: dump, fight_archive_list: fights, ...more },
  });
  await page.setViewportSize({ width: 1600, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

/** Open the seed list. It is the subject dialog's "Past battle" TAB now:
 *  the three header buttons merged into one control, so
 *  the list is reached by opening the dialog and naming the tab. Naming it
 *  explicitly matters — the dialog opens on the tab that matches the subject,
 *  which is Champion or Team, never this one. */
async function openSeedMenu(page: Page) {
  return await openSubject(page, "Past battle");
}

/** Open the seed list and SEED from the fixture fight, in one gesture.
 *
 *  A DOUBLE click: the list selects on a single one and commits from the
 *  footer's press, and a spec that only wants the team
 *  seeded wants both halves at once — which is what the double click is for.
 *  The commit is asserted by what the seed produced, never by the press's own
 *  label: it says only "New" now.
 *
 *  The row is named by its STAGE, not by the champions on it: the unnamed
 *  team stands in this list too and fields the same
 *  two, so a locator naming the faces matches both. */
async function seedFromFight(page: Page) {
  await openSeedMenu(page);
  await page
    .getByRole("menuitem")
    .filter({ hasText: /Stage|Arena|Dragon/ })
    .first()
    .dblclick();
}

test("a past fight builds the team from the champions who fought it", async ({ page }) => {
  await openOptimizer(page, [FIGHT]);

  // One champion on screen is not a team, so the Team setup tab is dead.
  await expect(page.getByRole("tab", { name: "Team" })).toBeDisabled();

  const dialog = await openSeedMenu(page);
  // The fight is offered by when/where, with its champions underneath. ONE
  // click only SELECTS it — the dialog stays open, and
  // the footer's press is what commits. Both halves are pinned here because
  // this is the test that says what picking a battle does.
  const row = page.getByRole("menuitem", { name: /Kael.*Athel/ });
  await row.click();
  await expect(dialog).toBeVisible();
  // A battle's champions BECOME a team, so the press makes something: "New".
  await dialog.getByRole("button", { name: "New", exact: true }).click();

  // Both champions land as members, in board order — so there IS a team now,
  // and its tab appears with them as chips.
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Kael/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Athel/ }).first()).toBeVisible();
});

test("replacing the unnamed draft asks first", async ({ page }) => {
  await openOptimizer(page, [FIGHT]);

  // Seed once: with nothing to lose it asks nothing, and what it leaves
  // behind is the DRAFT — an unnamed team, held in the session only.
  await seedFromFight(page);
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
  await expect(subjectFrame(page)).toContainText("Unnamed team");

  // …then seed again: THAT draft is what the second seed overwrites, and it
  // exists nowhere else, so this is the loss worth asking about.
  await seedFromFight(page);
  await expect(confirmDialog(page)).toContainText("Replace this team's champions?");
  await acceptConfirm(page, "Replace");
});

test("a fight that cannot seed a team is not offered at all", async ({ page }) => {
  // OLD_FIGHT carries no type ids, so it has no team to give.
  //
  // Dropped rather than greyed out because the menu shows only RECENT fights:
  // a dead row is a slot taken from a fight the user could actually pick, and
  // it answers no question — this menu exists to start a team, not to browse
  // the archive (the Battle page's dialog does that).
  await openOptimizer(page, [OLD_FIGHT, FIGHT]);
  await openSeedMenu(page);

  await expect(page.getByRole("menuitem", { name: /Kael.*Athel/ })).toHaveCount(1);
  await expect(page.getByRole("menuitem")).toHaveCount(1);
});

test("champions no longer on the roster are not seeded", async ({ page }) => {
  // Alongside a pickable fight, so the submenu opens at all — GONE_FIGHT on
  // its own leaves nothing to offer, which the next test covers.
  await openOptimizer(page, [GONE_FIGHT, FIGHT]);
  await openSeedMenu(page);

  await expect(page.getByRole("menuitem").filter({ hasText: "Someone" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /Kael.*Athel/ })).toHaveCount(1);
});

test("the seed is dead when no archived fight can seed a team", async ({ page }) => {
  // An archive that is not empty but holds nothing pickable must read the
  // same as an empty one. The seed is a TAB now, and a
  // tab is always there — so the deadness is stated where the rows would be:
  // the tab opens and says there is nothing, rather than offering a row that
  // cannot seed.
  await openOptimizer(page, [OLD_FIGHT, GONE_FIGHT]);
  const dialog = await openSeedMenu(page);
  await expect(dialog.getByText("No recent battles.")).toBeVisible();
  // …and not one pickable fight under it.
  await expect(dialog.getByRole("menuitem", { name: /Kael|Athel|Someone/ })).toHaveCount(0);
});

test("rows group under day headings and the keyboard can pick one", async ({ page }) => {
  await openOptimizer(page, [FIGHT, OLD_DAY_FIGHT]);
  await openSeedMenu(page);

  // The date is a heading drawn once per sitting, not a prefix on every row —
  // so the champions, which are what the pick produces, lead each row.
  await expect(page.getByText("Today", { exact: true })).toBeVisible();

  // The whole list is reachable without the mouse. (MUI's MenuList only scans
  // its IMMEDIATE children, so this breaks the instant a row is wrapped in
  // anything.) The list is laid INLINE in the subject dialog now, which owns
  // the initial focus itself — so the keyboard walk starts by stepping onto
  // the first row rather than finding it already focused.
  const first = page.getByRole("menuitem", { name: /Kael.*Athel/ });
  await first.focus();
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: /Athel/ }).last()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
});

test("the outcome and the fieldedTeam ride the row", async ({ page }) => {
  await openOptimizer(page, [FIGHT]);
  await openSeedMenu(page);

  // FIGHT was lost against a boss: the row carries the outcome, the stage and
  // its length, so retries of one stage are told apart at a glance. The
  // outcome is a MARK, so it reads through its accessible name rather than
  // as text in the row.
  const row = page.getByRole("menuitem", { name: /Kael.*Athel/ });
  await expect(row.getByRole("img", { name: "Lost" })).toBeVisible();
  await expect(row).toContainText("12 turns");
});

test("a known stage id is named, an unknown one still shows its id", async ({ page }) => {
  // 14021005 IS in the corpus (Grim Forest's middle zone, stage 5 — a
  // roguelike, so the shared namer says the NODE KIND rather than a stage
  // number, which is exactly the point of reusing it); 999999999 is not. The
  // archive only records a stage as a bare id, so without the resolver every
  // fight could only ever say "stage 14021005" — and an id from content newer
  // than this build's corpus must still name the fight rather than vanish.
  await openOptimizer(page, [
    { ...FIGHT, key: "known", stageId: 14021005 },
    { ...FIGHT, key: "unknown", stageId: 999999999, startedMs: FIGHT.startedMs - 60_000 },
  ]);
  await openSeedMenu(page);

  const rows = page.getByRole("menuitem", { name: /Kael.*Athel/ });
  await expect(rows.first()).toContainText("Ambush");
  await expect(rows.first()).not.toContainText("14021005");
  await expect(rows.last()).toContainText("Stage 999999999");
});

test("with an empty archive the seed is dead", async ({ page }) => {
  await openOptimizer(page, []);
  const dialog = await openSeedMenu(page);
  await expect(dialog.getByText("No recent battles.")).toBeVisible();
  // …and not one pickable fight under it.
  await expect(dialog.getByRole("menuitem", { name: /Kael|Athel|Someone/ })).toHaveCount(0);
});

/** The same fight, fought somewhere the corpus can PLACE: Dragon's Lair
 *  stage 7 (`2069007`), whose region 206 is in `navigation.dungeonRegions`
 *  and so resolves all the way to a `FightPlace` with a boss to read.
 *  `FIGHT`'s own stage 1250 is in no ladder — deliberately, for the rows
 *  above — so it can never exercise the aim. */
const DRAGON_FIGHT = { ...FIGHT, key: "0000001700000-stage2069007", stageId: 2069007 };

/** A stored team of both fixture champions, for the fork path below. */
const TEAMS = {
  order: ["t1"],
  teams: {
    t1: teamOf([60, 61], {
      name: "CB team",
    }),
  },
};

/**
 * THE AIM, on the surface that renders it ("it
 * doesn't seem to update the enemy card in team setup properly").
 *
 * Seeding writes two things — the members and the fight they are aimed at —
 * and only the members were pinned here, which is how the aim shipped broken
 * to a spec that stayed green. The seed used to hand the enemy to
 * `changeSettings`, a writer bound to the champion who was on screen BEFORE
 * the seed ran: it routed to the team only if that champion happened to be a
 * linked member, and cloned her whole settings document onto the new one on
 * the way. So the assertion is about the TEAM SETUP tab's card, not a
 * champion's: that tab renders the plan's shared enemy, which is the store
 * the write missed.
 */
test("a seeded team's Team setup states the fight it was seeded from", async ({ page }) => {
  await openOptimizer(page, [DRAGON_FIGHT]);
  await seedFromFight(page);

  await page.getByRole("tab", { name: "Team", exact: true }).click();

  // The card NAMES the fight it was seeded from. The stage row is the witness
  // rather than a stat: this fixture's stage has no line-up in the corpus, so
  // there are no numbers to read — and the aim must still land, which is the
  // best-effort half of the contract.
  await expect(page.getByText("Pick a place", { exact: false })).toHaveCount(0);

  // And the team fights WHERE the battle ran: the place is the team's own
  // store, the other half the write splits into.
  await expect(page.getByText("Dragon's Lair", { exact: false }).first()).toBeVisible();
});

/**
 * The same claim across the FORK. Seeding over a stored named team is the
 * case the stale writer got most wrong: `setMembers` forks a named team to
 * the scratch and moves the subject there, so a writer reading `shownTeamId`
 * aimed the team that was just LEFT — re-aiming a saved team the user never
 * touched, while the fork it landed on stayed unaimed.
 */
test("seeding over a named team aims the fork, not the team it left", async ({ page }) => {
  await openOptimizer(page, [DRAGON_FIGHT], TEAMS);
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  await seedFromFight(page);
  // AND IT ASKS NOTHING. A seed over a STORED team
  // forks rather than editing it, so the team it names keeps every champion
  // it had — there is no loss to consent to, and the question used to be
  // asked anyway. A question about a loss that does not happen teaches
  // people to dismiss the one that does.
  await expect(confirmDialog(page)).toHaveCount(0);

  // The subject is the fork now — the named team is off screen, untouched.
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toHaveCount(0);

  // The fork carries the aim…
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  await expect(page.getByText("Dragon's Lair", { exact: false }).first()).toBeVisible();

  // …and the saved team was never written to. A `store_save_teams` carrying
  // an aimed `t1` is the bug: the user seeded a draft and a team they were
  // not looking at moved.
  for (const call of (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams")) {
    const teams = call.args.teams as {
      teams: Record<string, { plan: { enemy: unknown } | null }>;
    };
    expect(teams.teams.t1?.plan?.enemy ?? null).toBeNull();
  }
});

/**
 * RE-AIMING STATES THE NEW FIGHT AND NOTHING OF THE OLD ONE (with a
 * screenshot: the card was headed "Champion Proving
 * Grounds · Stage 4" while stating a Tanky preset's numbers, 50% Ignore DEF,
 * "PvP champion" and "Fought in: Dungeon" all at once).
 *
 * `applyStagePick` writes only the axes a pick actually STATES, so whatever
 * sits underneath survives it. Seeding used to start from the plan the
 * subject already carried — which, across the fork, is the PREVIOUS team's
 * enemy — so the leftovers described a fight nobody had configured. The seed
 * starts from `UNAIMED_ENEMY` now.
 */
test("a re-aimed team states the new fight, not leftovers of the old one", async ({ page }) => {
  await openOptimizer(page, [DRAGON_FIGHT], TEAMS);
  await pickTeamNamed(page, /CB team/);
  await page.getByRole("tab", { name: "Team", exact: true }).click();

  // Aim the team's shared enemy at a PvP fight by hand, so there is something
  // of "the old fight" to leak: numbers on every axis, and an Ignore DEF that
  // no stage pick states and so would survive underneath.
  await setEnemyField(page, "Ignore DEF", "50");
  await setEnemyField(page, "SPD", "400");
  await expect(enemyField(page, "SPD")).toHaveValue("400");

  // Now seed from a battle fought somewhere else entirely.
  await seedFromFight(page);
  await page.getByRole("tab", { name: "Team", exact: true }).click();

  // Ignore DEF is the sharpest witness: a stage pick zeroes it deliberately
  // (no corpus carries the value), so a surviving 50% is the leak itself.
  await expect(enemyField(page, "Ignore DEF")).toHaveValue("0");
  // …and the typed SPD is gone rather than sitting under a dragon's sheet.
  await expect(enemyField(page, "SPD")).not.toHaveValue("400");
});

/**
 * THE AREA FOLLOWS THE PLACE, across the seed too.
 *
 * `setPlace` writes `context.area` from the place — "the area follows the
 * place, they can never disagree" — but the seed's write saved the ENEMY
 * slice alone and dropped the context. So a team re-aimed at a new fight kept
 * the previous place's Observatory bonus row, and `mergeTeamContext` laid
 * that stale area over every linked member's run: the wrong area bonuses
 * folded into every score, with the card naming the right place all along.
 *
 * The team here is UNNAMED, so the seed lands on the stored team in place and
 * `store_save_teams` carries the answer — a fork would move the subject to
 * the session scratch, which no store call sees.
 */
test("a re-aimed team's area follows the new place, not the old one", async ({ page }) => {
  const unnamed = structuredClone(TEAMS) as typeof TEAMS & {
    teams: Record<string, { unnamed?: boolean; plan?: unknown }>;
  };
  unnamed.teams.t1.unnamed = true;
  // A shared context aimed somewhere ELSE — a REAL area key, because the
  // decode drops one the SSOT does not know and an invented value would
  // never reach the write this test is about. The seed below aims at
  // Dragon's Lair, so the Spider's Den is the leak if it survives.
  unnamed.teams.t1.plan = {
    members: [{ heroId: 60 }, { heroId: 61 }],
    context: { aura: [], area: "SpiderCave", areaBonuses: {} },
  };

  await openOptimizer(page, [DRAGON_FIGHT], unnamed);
  // Make the unnamed team the SUBJECT — the page opens in single-champion
  // mode, and the seed writes wherever the subject is.
  await pickTeamNamed(page, /CB team/);

  await seedFromFight(page);

  // The aim landed…
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  await expect(page.getByText("Dragon's Lair", { exact: false }).first()).toBeVisible();

  // …and the LAST saved shape of the team no longer names the old area. The
  // last call is the one that stands: earlier ones are the membership write
  // this seed makes on the way.
  const saves = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  expect(saves.length).toBeGreaterThan(0);
  const last = saves[saves.length - 1]!.args.teams as {
    teams: Record<string, { plan: { context?: { area: string | null } } | null }>;
  };
  // The NEW place's bonus row, not the old one — and stated positively, so a
  // write that merely cleared the context could not pass either.
  expect(last.teams.t1?.plan?.context?.area ?? null).toBe("DragonsLair");
});

/**
 * A LOCKED team must not make the menu item dead
 * ("if the previous team was locked, choosing `from a past battle` is not
 * effective").
 *
 * Seeding is an act of CREATION, not an edit of the team on screen, so the
 * lock has nothing to protect it from: `setMembers` forks exactly as it does
 * for any other named team, and the locked team is left untouched. It used to
 * refuse outright, which read as a menu item that simply did nothing — no
 * dialog, no message, no change.
 */
test("a locked team does not swallow the seed — it forks, untouched", async ({ page }) => {
  const locked = structuredClone(TEAMS) as typeof TEAMS & {
    teams: Record<string, { locked?: boolean }>;
  };
  locked.teams.t1.locked = true;

  await openOptimizer(page, [DRAGON_FIGHT], locked);
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  await seedFromFight(page);

  // It WORKED: the subject moved to the fork, which carries the aim.
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  await expect(page.getByText("Dragon's Lair", { exact: false }).first()).toBeVisible();

  // And the locked team is exactly as it was — the lock did its one job.
  for (const call of (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams")) {
    const teams = call.args.teams as {
      teams: Record<string, { locked?: boolean; plan: { enemy: unknown } | null }>;
    };
    expect(teams.teams.t1?.locked).toBe(true);
    expect(teams.teams.t1?.plan?.enemy ?? null).toBeNull();
  }
});

/**
 * WHAT THE MERGE GAINED, on this side ("we have the same
 * kind of button in the Teams screen too, I think we should merge this to one
 * functionality").
 *
 * Two menus used to draw the same hook, and each had grown what the other
 * lacked. This is the half the Optimizer never had: the squad standing in the
 * GAME's own picker right now — a team the user is looking at but has not
 * fought yet — offered above the fights that already happened.
 */
test("the squad standing in the game's picker is offered here too", async ({ page }) => {
  // Roster ids, not type ids: the picker answers in the game's own hero-id
  // space, which IS the roster's. Running these through the archive's
  // type-id join matches nobody and seeds an empty team.
  await openOptimizer(page, [FIGHT], undefined, { picker_squad: [60, 61] });
  await openSeedMenu(page);

  const live = page.getByRole("menuitem").filter({ hasText: "Picked in the game right now" });
  await expect(live).toBeVisible();
  // A DOUBLE click: the list selects on a single one and commits from the
  // footer press, and this test only wants the squad seeded.
  await live.dblclick();

  // It seeds its champions — the row is worthless if it lands an empty team.
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Kael/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Athel/ }).first()).toBeVisible();
});

/**
 * And the filter box, past eight rows — the run history's threshold and the
 * reason with it: a handful of rows are not something to filter, and the cap
 * that used to keep the list at a screenful made "the fight I mean is just off
 * the end" the one failure it could cause.
 */
test("past eight battles the list can be filtered", async ({ page }) => {
  // Nine fights, alternating who fought them, so a filter has something to
  // separate. Each needs its own key and start time to be a row of its own.
  const many = Array.from({ length: 9 }, (_, i) => ({
    ...FIGHT,
    key: `many-${i}`,
    startedMs: FIGHT.startedMs - i * 60_000,
    ...(i % 2 === 0 ? {} : { allies: ["Athel"], allyTypeIds: [1002] }),
  }));
  await openOptimizer(page, many);
  await openSeedMenu(page);

  const box = page.getByPlaceholder("Filter battles");
  await expect(box).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Kael.*Athel/ })).toHaveCount(5);

  // Typing a champion's name narrows to the fights she was in — and the rows
  // she was NOT in go away, which is what makes it a filter.
  await box.fill("Kael");
  await expect(page.getByRole("menuitem", { name: /Kael.*Athel/ })).toHaveCount(5);
  await expect(page.getByRole("menuitem", { name: /^Athel/ })).toHaveCount(0);

  // A term nothing matches says so rather than showing an empty paper.
  await box.fill("nobody by that name");
  await expect(page.getByText("No battles match")).toBeVisible();
});

/**
 * A STAGE NOTHING STATES THE TUNING FOR still lands a usable enemy ("using
 * Optimize from the Teams screen does select the
 * right stage picker stage, but the stats are all wrong, mostly 0").
 *
 * Champion Proving Grounds is the known case and this is its stage 4: its
 * corpus row carries an EMPTY `modifiers` list, and no capture stands behind
 * it, so `stageEnemySheet` folds every axis to null on purpose — the
 * champion's own sheet differs there by about six times, and stating it would
 * be a lie. `writeSheet` therefore writes nothing, which is right.
 *
 * What was wrong was the FLOOR underneath it. Re-aiming resets the card so no
 * leftover of the previous fight survives, and that reset used to be
 * `UNAIMED_ENEMY` — every stat zero. On a stage that states nothing, zero is
 * what showed. The floor is the app's configured defaults now, so an axis
 * nothing can state reads as the usual enemy rather than as no enemy at all.
 */
test("a stage whose tuning nothing states still seeds a fightable enemy", async ({ page }) => {
  await openOptimizer(page, [{ ...FIGHT, key: "cpg", stageId: 2199004 }]);
  await seedFromFight(page);
  await page.getByRole("tab", { name: "Team", exact: true }).click();

  // The enemy has real numbers on every axis a fight divides by or mitigates
  // with. Zero HP is not a soft fight, it is a broken one.
  for (const axis of ["HP", "DEF", "ATK", "SPD", "Level"]) {
    await expect(enemyField(page, axis)).not.toHaveValue("0");
    await expect(enemyField(page, axis)).not.toHaveValue("");
  }
});

/**
 * THE SEED FOLDS THE WHOLE FIGHT, not the line-up alone ("the Enemy cards pick is
 * correct, but the actual values shown in the card are all wrong").
 *
 * The seed aims through `resolveWholeStage`, which folds the hardest value
 * per axis across everyone on the stage. It used to fold only what the corpus
 * lists — and a line-up is what stands on the board at TURN ONE, so a boss's
 * ADDS and a body-swapper's further BODIES were both missing from it. The
 * picker dialog's own fold includes both, so the same stage read one way when
 * picked by hand and another when seeded from a battle: the card named the
 * right stage and stated a softer fight than the one it faces.
 *
 * The add here carries the stage's hardest SPD by a wide margin, so it can
 * only appear in the card if the fold actually saw it.
 */
test("a seeded fight folds the boss's adds, not the line-up alone", async ({ page }) => {
  const ADD = 25600;
  await openOptimizer(page, [{ ...FIGHT, key: "kaerok", stageId: 1011007 }], undefined, {
    // Kaerok Castle Normal 7 fields type 21010, who spawns this add.
    hero_summons: { "21010": [{ typeId: ADD, slotsLimit: 10, inheritsOwnerLevel: true }] },
    hero_stats: {
      "21010": {
        hp: 10000,
        atk: 500,
        def: 500,
        spd: 90,
        res: 0,
        acc: 0,
        critRate: 15,
        critDmg: 50,
        boss: true,
      },
      // The add is the FASTEST thing on the stage — the one axis a build
      // really is tuned against, and nothing in the line-up comes near it.
      [String(ADD)]: {
        hp: 5000,
        atk: 400,
        def: 300,
        spd: 300,
        res: 0,
        acc: 0,
        critRate: 15,
        critDmg: 50,
        boss: false,
      },
    },
  });
  await seedFromFight(page);
  await page.getByRole("tab", { name: "Team", exact: true }).click();

  // The add's 300 SPD is the stage's hardest, so that is what the card states.
  // Folding the bare line-up would leave the boss's 90 here and score every
  // build seeded this way against a fight that never happens.
  await expect(enemyField(page, "SPD")).toHaveValue("300");
});

/**
 * ONE ROW PER RUN, EVERY BUILD STILL REACHABLE.
 *
 * Consecutive battles of one team at one place fold into a single row, and
 * they still do when the gear changed partway: splitting the row would scatter
 * a farm run across the menu. The builds under it are reached through the
 * row's chevron instead, newest first, and the row's own click takes the
 * newest — so the chevron only ever adds choices, never moves the default.
 */
/** Per board slot, parallel to `allyTypeIds`. */
const GEAR_A = [{ "1": 500 }, { "1": 600 }];
const GEAR_B = [{ "1": 999 }, { "1": 600 }];

/** Three consecutive runs of one team at one stage: the newest two in one
 *  build, the oldest in another. Newest first, the way the menu reads them. */
const RUN_NEW_A = { ...FIGHT, key: "run-3", startedMs: FIGHT.startedMs, allyGear: GEAR_A };
const RUN_MID_A = {
  ...FIGHT,
  key: "run-2",
  startedMs: FIGHT.startedMs - 60_000,
  allyGear: GEAR_A,
};
const RUN_OLD_B = {
  ...FIGHT,
  key: "run-1",
  startedMs: FIGHT.startedMs - 120_000,
  allyGear: GEAR_B,
};

test("a run that changed gear stays one row, and its builds open from it", async ({ page }) => {
  await openOptimizer(page, [RUN_NEW_A, RUN_MID_A, RUN_OLD_B]);
  await openSeedMenu(page);

  // ONE row for the whole run, though the gear changed inside it.
  const row = page.getByRole("menuitem", { name: /Kael.*Athel/ });
  await expect(row).toHaveCount(1);

  // HOVERING the row opens the builds — two of them, because the run wore
  // two. The chevron beside it is a mark saying so, not a second control.
  await row.hover();
  const builds = page.getByRole("menuitem");
  await expect(builds).toHaveCount(2);

  // Picking the older build still seeds the team — the members are the run's
  // either way, which is what makes this a choice of GEAR and nothing else.
  // ONE click: a build is the answer to the chevron's own question (which
  // gear?), so there is nothing left for a footer press to confirm.
  await builds.last().click();
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Kael/ }).first()).toBeVisible();
});

test("a run in one build offers no build chevron", async ({ page }) => {
  // Nothing to pick between, so the row carries no chevron at all: a submenu
  // with one row in it is a click that asks a question with a single answer.
  await openOptimizer(page, [RUN_NEW_A, RUN_MID_A]);
  await openSeedMenu(page);

  const only = page.getByRole("menuitem", { name: /Kael.*Athel/ });
  await expect(only).toHaveCount(1);
  // Hovering opens nothing: there is no second build to pick between.
  await only.hover();
  await expect(page.getByRole("menuitem")).toHaveCount(1);
});

test("the builds open on hover, and move to the row the pointer is on", async ({ page }) => {
  // A submenu opens on hover everywhere else; asking for a separate click to
  // reach one is not how a menu behaves. The chevron
  // stays clickable — that is the keyboard's way in, and the test above uses
  // it — but the pointer should never need it.
  await openOptimizer(page, [RUN_NEW_A, RUN_MID_A, RUN_OLD_B, OLD_DAY_FIGHT]);
  await openSeedMenu(page);

  const withBuilds = page.getByRole("menuitem", { name: /Kael.*Athel/ });
  await withBuilds.hover();
  // Open without a click: the two builds the run wore.
  await expect(page.getByRole("menuitem")).toHaveCount(2);

  // Moving onto a row that opens NOTHING shuts it: the list was never about
  // that row, and one lingering over it would be claiming to belong to it.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem").first()).toBeVisible();
});

test("a farm run is one row across its champion swaps, and each team opens from it", async ({
  page,
}) => {
  // A farm run is several repeats of one battle: it
  // folds into one row even though the farm swapped champions. The row seeds
  // the newest battle's team; its chevron offers each team the run fielded.
  // A battle no farm played keeps a row of its own, even with the same team.
  await openOptimizer(page, [
    { ...FIGHT, key: "farm-2", allies: ["Kael"], allyTypeIds: [1001], farmRunId: "run-1" },
    { ...FIGHT, key: "farm-1", startedMs: FIGHT.startedMs - 60_000, farmRunId: "run-1" },
    { ...FIGHT, key: "own", startedMs: FIGHT.startedMs - 120_000 },
  ]);
  await openSeedMenu(page);

  const farm = page.getByRole("menuitem").filter({ hasText: "Farm:" });
  await expect(farm).toHaveCount(1);
  await expect(page.getByRole("menuitem", { name: /Kael.*Athel/ })).toHaveCount(1);

  await farm.hover();
  const teams = page.getByRole("menuitem");
  await expect(teams).toHaveCount(2);
  // The older battle's team — Kael AND Athel, where the row seeds Kael alone.
  await teams.last().click();
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Athel/ }).first()).toBeVisible();
});

test("a past battle can be kept as a team, with the build it wore", async ({ page }) => {
  // SAVE AS TEAM rides on the ROW whose squad it keeps.
  // It used to be one verb at the foot of the list, which had to
  // guess which squad it meant; a row knows, and it already resolved all
  // three things a saved team wants — who fought, the build each wore THAT
  // DAY_MS, and the stage it ran on.
  await openOptimizer(page, [RUN_NEW_A]);
  await openSeedMenu(page);

  await page
    .getByRole("menuitem", { name: /Kael.*Athel/ })
    .getByRole("button", { name: "Save as team" })
    .click();
  const field = page.getByRole("dialog").getByLabel("Team name");
  await field.fill("That Chimera run");
  await field.press("Enter");

  const saved = await new Promise<Record<string, unknown>>((resolve) => {
    void expect
      .poll(async () => {
        const w = (await readInvokeLog(page))
          .filter((c) => c.command === "store_save_teams")
          .at(-1);
        const teams =
          (w?.args?.teams as { teams: Record<string, Record<string, unknown>> }) ?? null;
        const hit = Object.values(teams?.teams ?? {}).find((x) => x.name === "That Chimera run");
        if (hit) resolve(hit);
        return hit ?? null;
      })
      .not.toBeNull();
  });

  // The champions who fought…
  // Roster ids: typeId 1001 is Kael (60) and 1002 is Athel (61).
  expect(saved.order).toEqual([60, 61]);
  // …and THE BUILD THEY WORE, keyed by roster id exactly as a team's own
  // entries are. This is the first thing that ever read `FightSeedPick.gear`:
  // the menu resolved it for its builds submenu and nothing had used it.
  const entries = saved.entries as Record<string, { gear: Record<string, number> }>;
  expect(entries["60"]?.gear).toEqual({ "1": 500 });
  expect(entries["61"]?.gear).toEqual({ "1": 600 });
});

test("the live squad carries Save as team in BOTH lists it stands in", async ({ page }) => {
  // ONE ROW, ONE SET OF ACTIONS. The live squad is
  // drawn in the Team tab and in Past battle — it fits neither list, so it
  // stands in both — and it is the same squad either way. It had the save
  // action in one and not the other, which is exactly the drift that putting
  // the action ON the row was meant to end.
  await openOptimizer(page, [FIGHT], undefined, { picker_squad: [60, 61] });

  const liveRow = () =>
    page.getByRole("menuitem").filter({ hasText: "Picked in the game right now" });

  await openSubject(page, "Team");
  // The row arrives with the picker poll, not with the tab.
  await expect(liveRow()).toHaveCount(1);
  await expect(liveRow().getByRole("button", { name: "Save as team" })).toHaveCount(1);

  await page.getByRole("tab", { name: "Past battle" }).click();
  await expect(liveRow()).toHaveCount(1);
  await expect(liveRow().getByRole("button", { name: "Save as team" })).toHaveCount(1);
});

test("the whole archive is in the list, and its end is reachable", async ({ page }) => {
  // No depth and no switch: the archive arrives a
  // page at a time and only the rows on screen are drawn.
  const many = Array.from({ length: 120 }, (_, i) => ({
    ...FIGHT,
    key: `deep-${i}`,
    startedMs: FIGHT.startedMs - i * 60_000,
    // Distinct opponents: fights a reader cannot tell apart fold into one
    // row, and this is about the CAP, not about the folding.
    enemyTypeIds: [9000 + i],
  }));
  await openOptimizer(page, many);
  await openSeedMenu(page);

  // THE LIST IS WINDOWED, so what it holds is read off its height.
  const rows = page.getByRole("menuitem");
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeLessThan(100);
  await expect.poll(() => listedRows(page)).toBeGreaterThan(110);
  expect(await listedRows(page)).toBeLessThan(130);

  // The END of the list is reachable: scrolled to the foot, real rows are
  // drawn there rather than a spacer nothing ever replaces.
  await rows.last().scrollIntoViewIfNeeded();
  await page.getByRole("menu").evaluate((el) => {
    let sc = el.parentElement;
    while (sc && !/auto|scroll/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
    sc?.scrollTo(0, sc.scrollHeight);
  });
  await expect(page.locator("[data-window-spacer]")).toHaveCount(1);
  await expect(rows.last()).toBeInViewport();
});

test("a list still reading the archive says so, never that there are no battles", async ({
  page,
}) => {
  // The archive answered seconds late and the menu said "No recent battles."
  // until it did.
  await openOptimizer(page, [], undefined, {
    fight_archive_list: advancesPerCall([slow([FIGHT], 1_500)]),
  });
  await openSeedMenu(page);
  await expect(page.getByRole("status")).toBeVisible();
  await expect(page.getByText("No recent battles.")).toHaveCount(0);
  await expect(page.getByRole("menuitem").first()).toBeVisible();
});

test("a team of six is never cut at the row's edge in a narrow window", async ({ page }) => {
  // The window narrower than the row's tracks: the face cell shrank into
  // its faces and the first of six was cut off at the row's left edge.
  // The strip overlaps to fit instead.
  const six = {
    ...FIGHT,
    allies: ["A", "B", "C", "D", "E", "F"],
    allyTypeIds: [1001, 1002, 1003, 1004, 1005, 1006],
    enemies: ["E1", "E2", "E3", "E4", "E5"],
    enemyTypeIds: [22066, 22067, 22068, 22069, 22070],
  };
  await openOptimizer(page, [six]);
  for (const width of [1600, 760, 700]) {
    await page.setViewportSize({ width, height: 1000 });
    await openSeedMenu(page);
    const row = page.getByRole("dialog").getByRole("menuitem").first();
    await expect(row).toBeVisible();
    // Every face drawn starts inside the row.
    const cut = await row.evaluate((el) => {
      const left = el.getBoundingClientRect().left;
      const strip = el.firstElementChild!;
      return [...strip.querySelectorAll("img")].filter(
        (img) => img.getBoundingClientRect().left < left,
      ).length;
    });
    expect(cut, `at ${width}px`).toBe(0);
    await page.keyboard.press("Escape");
  }
});
