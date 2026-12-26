/**
 * A LIVE ARENA TEAM'S PICKS AND BANS (one card): a team placed at Live Arena shows its
 * draft calls, its ban order and its leader order beside its members (the pick order). A ban may
 * name any champion of the game, owned or not, picked in the champion
 * dialog; a draft call says IF they picked any of a list THEN pick, ban or
 * lead the first of another; a champion of the team
 * stands in the leader order, dragged to change it. Read back from
 * the mocked `store_save_teams`: the team carries its draft.
 */
import { expect, test } from "./fixtures";
import { rightClickPick } from "./menus";
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  heroRow,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const KAEL = 1001;
const KAEL_ID = 60;
const ATHEL_ID = 61;
/** A champion nobody on this account has. */
const SIPHI = 7770;

async function lastLive(page: Parameters<typeof readInvokeLog>[0]) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const teams = calls.at(-1)?.args?.teams as {
    teams: Record<string, { battle: { live: Record<string, unknown> } }>;
  };
  return teams?.teams.t1?.battle.live;
}

test("a Live Arena team bans any champion and makes a draft call", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      hero_search: [
        heroRow(KAEL, "Kael", "Dark Elves", "magic", "rare"),
        heroRow(SIPHI, "Siphi the Lost Bride", "Undead Hordes", "magic", "legendary"),
      ],
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Live",
            battle: { place: { t: "liveArena" } },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("Ban order")).toBeVisible();
  await expect(page.getByText("Leader order")).toBeVisible();

  // A ban: any champion of the game, one this account does not own.
  await page.getByRole("button", { name: "Champions…", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Search name…").fill("Siph");
  await dialog.getByText("Siphi the Lost Bride").first().click();
  await dialog.getByRole("button", { name: "Ban these" }).click();
  await expect
    .poll(async () => (await lastLive(page))?.bans)
    .toEqual([{ type_id: SIPHI, name: "Siphi the Lost Bride" }]);

  // A draft call: IF they picked Siphi THEN pick Kael. Each list opens the
  // champion dialog: theirs the whole game, a pick the team's members.
  await page.getByRole("button", { name: "Add draft call" }).click();
  await page.getByRole("button", { name: "Add a champion" }).first().click();
  dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Search name…").fill("Siph");
  await dialog.getByText("Siphi the Lost Bride").first().click();
  await dialog.getByRole("button", { name: "Use these" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Add a champion" }).last().click();
  await page.getByRole("dialog").getByText("Kael").first().click();
  await expect
    .poll(async () => (await lastLive(page))?.calls)
    .toMatchObject([
      {
        op: "and",
        lines: [
          {
            k: "theyPicked",
            champs: [{ type_id: SIPHI, name: "Siphi the Lost Bride" }],
            not: false,
          },
        ],
        then: "pick",
        champs: [{ type_id: KAEL - (KAEL % 10) }],
      },
    ]);
  // A THEN that bans names theirs: switching to it empties the list.
  await page.getByRole("button", { name: "Ban", exact: true }).click();
  await expect
    .poll(async () => (await lastLive(page))?.calls)
    .toMatchObject([{ then: "ban", champs: [] }]);

  // There is always a leader order: with none named, every member stands in
  // it. Dragging the second before the first names them both, in that order.
  // The window is tall enough to hold both ends of the drag.
  await page.setViewportSize({ width: 1400, height: 1600 });
  const order = page
    .getByText("Leader order")
    .locator("xpath=ancestor::*[contains(@class,'MuiTypography')][1]/following-sibling::*[1]");
  const faces = order.getByRole("img");
  await expect(faces).toHaveCount(2);
  const second = (await faces.nth(1).boundingBox())!;
  const first = (await faces.nth(0).boundingBox())!;
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width / 2 + 12, second.y + second.height / 2);
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2, { steps: 8 });
  await page.mouse.move(first.x + first.width / 2 + 1, first.y + first.height / 2);
  await page.mouse.up();
  // A leader is a COPY: the members' own hero ids.
  await expect.poll(async () => ((await lastLive(page))?.leaderIds as number[])?.length).toBe(2);
  expect(((await lastLive(page))?.leaderIds as number[])[1]).toBe(KAEL_ID);

  // The first face let go in the row's open space past the last one goes
  // last: the row's own centre never wins over the keys.
  const lead = (await faces.nth(0).boundingBox())!;
  const tail = (await faces.nth(1).boundingBox())!;
  await page.mouse.move(lead.x + lead.width / 2, lead.y + lead.height / 2);
  await page.mouse.down();
  await page.mouse.move(lead.x + lead.width / 2 + 12, lead.y + lead.height / 2);
  // The row's own centre, well past both faces: there it used to win.
  const row = (await order.boundingBox())!;
  const past = Math.max(row.x + row.width / 2, tail.x + tail.width * 2);
  await page.mouse.move(past, tail.y + tail.height / 2, { steps: 8 });
  await page.mouse.move(past + 1, tail.y + tail.height / 2);
  await page.mouse.up();
  await expect.poll(async () => ((await lastLive(page))?.leaderIds as number[])?.[0]).toBe(KAEL_ID);
});

// BAN IN LIVE ARENA: a Live Arena battle's menu bans
// their champions in the team that played it, and the champion dialog opens
// on the champions met in PvP.
test("a Live Arena battle bans their champion in the team that played", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      hero_search: [
        heroRow(KAEL, "Kael", "Dark Elves", "magic", "rare"),
        heroRow(SIPHI, "Siphi the Lost Bride", "Undead Hordes", "magic", "legendary"),
      ],
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], { name: "Live", battle: { place: { t: "liveArena" } } }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
      store_load_family: byArg("family", {
        arenaLog: {
          battles: [
            {
              id: "l1",
              kind: "live",
              atMs: Date.now() - 60_000,
              enemyId: 501,
              enemyName: "Rival",
              enemyTeams: [[SIPHI]],
              teams: [{ id: 0, name: "Live", champs: [KAEL] }],
              won: false,
              points: -4,
              rounds: [],
              how: "auto",
              fights: [],
              draft: { teamId: "t1", weFirst: true, steps: [], us: {}, them: {} },
            },
          ],
          avoided: [],
          gems: [],
        },
        routines: null,
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Live Arena" }).click();
  await page.getByRole("tab", { name: "Battles" }).click();
  await rightClickPick(page, page.getByText("Rival", { exact: true }).first(), "Ban Siphi");
  await expect
    .poll(async () => (await lastLive(page))?.bans)
    .toEqual([{ type_id: SIPHI, name: "Siphi the Lost Bride" }]);

  // Live Arena teaches the chances too, so its battle
  // menu leaves the battle out of them, as a Classic battle's does.
  await expect(page.getByText(/The win chance uses \d+ of 1 battle\./)).toBeVisible();
  await rightClickPick(
    page,
    page.getByText("Rival", { exact: true }).first(),
    "Leave this battle out",
  );
  await expect
    .poll(async () => {
      const saved = (await readInvokeLog(page)).filter(
        (c) => c.command === "store_save_family" && c.args.family === "arenaLog",
      );
      return (saved.at(-1)?.args.value as { leftOutBattles?: string[] })?.leftOutBattles;
    })
    .toEqual(["l1"]);
  await expect(page.getByText("1 left out")).toBeVisible();

  // The champion dialog opens on the champions met in PvP.
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Champions…", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Met in PvP" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.getByText("Siphi the Lost Bride")).toBeVisible();
  await expect(dialog.getByText("Kael")).toHaveCount(0);
  // Champions not owned are faces only: no table, no cards.
  await expect(dialog.getByRole("button", { name: "Table with stats" })).toHaveCount(0);
});

// THE LEADER'S AURA: under each face of the leader
// order stands the aura that works in Live Arena — a Dungeon aura is not
// shown — and a leader whose aura gives more of a stat than one before them
// gives is marked; a different stat is never weighed against it.
test("the leader order shows each Live Arena aura and marks a stronger one later", async ({
  page,
}) => {
  const sheet = (
    aura: { stat: string; absolute: boolean; amount: number; area: string | null }[],
  ) => ({
    hp: 125,
    atk: 93,
    def: 82,
    spd: 107,
    res: 30,
    acc: 0,
    critRate: 15,
    critDmg: 50,
    boss: false,
    aura: aura.map((a) => ({ element: null, faction: null, ...a })),
  });
  const kaelType = KAEL - (KAEL % 10);
  const athelType = ATHEL_DISTINCT - (ATHEL_DISTINCT % 10);
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      // The aura sits on each champion's OWN (ascended) type id; the base
      // form has none, as an ascension can bring the aura.
      hero_stats: {
        [kaelType]: sheet([]),
        [athelType]: sheet([]),
        [KAEL]: sheet([
          { stat: "Attack", absolute: false, amount: 0.33, area: null },
          { stat: "Speed", absolute: true, amount: 15, area: "Arena" },
          { stat: "Speed", absolute: true, amount: 30, area: "Dungeon" },
        ]),
        [ATHEL_DISTINCT]: sheet([{ stat: "Speed", absolute: true, amount: 19, area: "Arena" }]),
      },
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Live",
            battle: {
              place: { t: "liveArena" },
              live: { calls: [], bans: [], leaderIds: [KAEL_ID, ATHEL_ID] },
            },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  const order = page
    .getByText("Leader order")
    .locator("xpath=ancestor::*[contains(@class,'MuiTypography')][1]/following-sibling::*[1]");
  await expect(order.getByText("+33% ATK")).toBeVisible();
  // The Dungeon speed does nothing in Live Arena: not shown.
  await expect(order.getByText("+30 SPD")).toHaveCount(0);
  const athel = order.getByText("+19 SPD");
  await expect(athel).toBeVisible();
  // More speed than the leader before: Athel, second, is marked, and the
  // hover says why. The leader before is not.
  await expect(order.getByText("+33% ATK").locator("xpath=ancestor::div[1]")).toHaveCSS(
    "outline-style",
    "none",
  );
  await expect(athel.locator("xpath=ancestor::div[1]")).toHaveCSS("outline-style", "dashed");
  await athel.hover();
  await expect(
    page.getByText("They have more of this stat than an earlier leader. Move them up."),
  ).toBeVisible();
});

// A LOCKED team's Picks and bans reads as its Skill priorities do:
// every control stands where it is, at full strength, and is
// dead — nothing greyed out of sight, nothing hidden, the lock in the hover.
test("a locked team's picks and bans stand dead as its skill priorities do", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Live",
            locked: true,
            battle: {
              place: { t: "liveArena" },
              live: {
                calls: [
                  {
                    id: "c1",
                    op: "and",
                    lines: [
                      {
                        k: "theyPicked",
                        champs: [{ type_id: SIPHI, name: "Siphi" }],
                        not: false,
                      },
                    ],
                    then: "pick",
                    champs: [],
                  },
                ],
                bans: [],
                leaderIds: [],
              },
            },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  // The kind reads as it stands — read-only, not greyed — and opens nothing.
  const kind = page.getByRole("combobox").filter({ hasText: "They picked" });
  await expect(kind).toBeVisible();
  await expect(kind).not.toHaveClass(/Mui-disabled/);
  await kind.click();
  await expect(page.getByRole("option", { name: "We picked" })).toHaveCount(0);
  // The grip and the "+" stay, dead; the buttons are dead.
  await expect(page.getByRole("button", { name: "Drag to move this draft call" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a champion" }).last()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add draft call" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add line" })).toBeDisabled();
});
