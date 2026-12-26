/**
 * EVERY CHAMPION FACE NAMES ITS SOURCE (docs/face-cards.md).
 * The sweep opens the main screens on the made-up demo account
 * and fails on any portrait that sits in no `ChampFace` — a face that decided
 * for itself what its hover shows. The per-source checks hover one face of
 * each kind and read the card's `data-face-card` (`kind:level`), and that a
 * face inside a row with its own plate opens ONE stack, not two plates.
 */
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Page } from "./fixtures";
import { openSubject } from "./picker";
import { byArg, DEFAULT_RESPONSES, defaultConfigForTest, mockTauri } from "./tauri-mock";
import { openPage } from "./nav";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  DEMO_TEAM_IDS,
  demoChampionId,
  demoHeroSearch,
  demoHeroStats,
  demoKits,
  demoStore,
  demoTeams,
} from "./demo-account";

test.use({ viewport: { width: 1600, height: 1000 } });

const NOW = Date.now();
const champ = (id: number) => DEMO_CHAMPIONS.find((c) => c.id === id)!;
const nameOf = (id: number) => champ(id).hero.name;
const typeOf = (id: number) => champ(id).hero.id;
const OURS = [6200, 4750, 3600, 5770].map(demoChampionId);
const THEIRS = [1510, 440, 930, 1120].map(demoChampionId);

/** Nine made-up pieces of two real sets. */
const pieces = (big: number, small: number) => [
  ...[1, 2, 3, 4].map((slot) => ({ slot, set: big, rank: 6, rarity: 5, ascend: 0 })),
  ...[5, 6].map((slot) => ({ slot, set: small, rank: 6, rarity: 4, ascend: 0 })),
  ...[7, 8, 9].map((slot) => ({ slot, set: 0, rank: 6, rarity: 5, ascend: 0 })),
];
const build = (id: number, ally: boolean, spd: number) => ({
  typeId: typeOf(id),
  ally,
  heroId: ally ? id : 0,
  stats: { speed: spd, maxHp: 40_000, attack: 3_000, defence: 2_500, resistance: 120 },
  sets: ally ? { "19": 4, "7": 2 } : { "4": 4, "50": 2 },
  setSkills: [],
  pieces: ally ? pieces(19, 7) : pieces(4, 50),
  masteries: [],
  level: 60,
  grade: 6,
  empower: 0,
  blessing: 0,
  blessingGrade: 0,
  relic: 0,
  relicRank: 0,
  relicLevel: 0,
  aura: {},
});
const battle = (i: number) => ({
  id: `b${i}`,
  kind: "classic",
  // Two days ago and earlier: an enemy's build is read a day after its battle.
  atMs: NOW - 2 * DAY_MS - i * 3_600_000,
  enemyId: 100 + i,
  enemyName: `Opponent ${i}`,
  enemyTeams: [THEIRS.map(typeOf)],
  enemyPower: 300_000,
  enemyAccountPower: 5_000_000,
  teams: [{ id: 2, name: "Arena speed", champs: OURS.map(typeOf) }],
  myPower: 870_000,
  won: true,
  points: 8,
  rounds: [],
  fights: [
    {
      key: `f${i}`,
      turns: 9,
      quick: false,
      units: [],
      builds: [
        ...OURS.map((id, k) => build(id, true, 220 + k)),
        ...THEIRS.map((id, k) => build(id, false, 200 + k)),
      ],
    },
  ],
  chance: 0.6,
  tryN: 1,
  how: "auto",
});
const LOG = { battles: [battle(1), battle(2)], avoided: [], gems: [], defences: [] };

/** The demo teams, with Lilitu's saved gear one piece off what she wears:
 *  a card that has two states to show. */
function teamsSavedApart() {
  const teams = demoTeams();
  const cb = teams.teams["demo-cb"];
  const key = String(DEMO_TEAM_IDS[0]);
  const entry = cb.entries[key]!;
  const [slot] = Object.keys(entry.gear);
  cb.entries[key] = { ...entry, gear: { ...entry.gear, [slot!]: 0 } };
  return teams;
}

async function boot(page: Page, extra: Record<string, unknown> = {}) {
  const config = defaultConfigForTest();
  const board = DEFAULT_RESPONSES.account_board as Record<string, unknown>;
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      app_version: "1.2.3",
      get_config: { ...config, about: { ...config.about, seen_version: "1.2.3" } },
      store_get: { ...demoStore(), teams: demoTeams() },
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: NOW - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: { ...board, account: DEMO_ACCOUNT_VIEW },
      hero_search: demoHeroSearch(),
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
      store_load_family: byArg("family", { arenaLog: LOG, routines: null }),
      ...extra,
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
}

/** Portraits on screen that sit in no `ChampFace`. */
const bareFaces = (page: Page) =>
  page
    .locator("[data-portrait]")
    .evaluateAll((els) =>
      els
        .filter((el) => !el.closest("[data-face]"))
        .map((el) => el.getAttribute("alt") ?? el.querySelector("img")?.getAttribute("alt") ?? "?"),
    );

/** Hover a face and read what its card is. */
async function cardOf(page: Page, face: ReturnType<Page["locator"]>) {
  await face.hover();
  const card = page.locator("[data-face-card]").last();
  await expect(card).toBeVisible();
  return card.getAttribute("data-face-card");
}

test("every portrait on the main screens sits in a ChampFace", async ({ page }) => {
  await boot(page);
  const screens: [string, () => Promise<void>][] = [
    ["Champions", async () => page.getByRole("button", { name: "Champions", exact: true }).click()],
    [
      "Teams",
      async () => {
        await page.getByRole("button", { name: "Teams" }).click();
        await page.getByText("Demon Lord UNM").first().click();
      },
    ],
    [
      "Battle plan",
      async () =>
        page
          .getByRole("tablist", { name: "Team tabs" })
          .getByRole("tab", { name: "Battle plan" })
          .click(),
    ],
    ["Optimizer", async () => page.getByRole("button", { name: "Optimizer", exact: true }).click()],
    ["Arena stats", async () => page.getByRole("button", { name: "Arena stats" }).click()],
    ["Arena battles", async () => page.getByRole("tab", { name: "Battles", exact: true }).click()],
    ["Arena summary", async () => page.getByRole("tab", { name: "Summary", exact: true }).click()],
  ];
  for (const [name, open] of screens) {
    await open();
    await page.waitForTimeout(400);
    expect(await bareFaces(page), `bare portraits on ${name}`).toEqual([]);
  }
});

test("a team's face shows her with the team's saved gear", async ({ page }) => {
  await boot(page, { store_get: { ...demoStore(), teams: teamsSavedApart() } });
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByText("Demon Lord UNM").first().click();
  const lilitu = page.getByRole("img", { name: nameOf(DEMO_TEAM_IDS[0]!) }).first();
  expect(await cardOf(page, lilitu)).toBe("copy:full");
  await expect(page.getByText("Saved", { exact: true }).last()).toBeVisible();
});

test("a recorded battle's face shows that battle's build, gear included", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Battles", exact: true }).click();
  const ours = page.getByRole("img", { name: nameOf(OURS[0]!) }).first();
  expect(await cardOf(page, ours)).toBe("fought:full");
});

test("an enemy face inside a row's plate opens one stack, not two plates", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Battles", exact: true }).click();
  const theirs = page.getByRole("img", { name: nameOf(THEIRS[0]!) }).first();
  expect(await cardOf(page, theirs)).toBe("fought:full");
  // The row's words ride the face's stack; the row's own plate stays shut.
  await expect(page.getByRole("tooltip")).toHaveCount(1);
});

test("a met enemy shows her average over the battles", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Summary", exact: true }).click();
  const kael = page.getByRole("img", { name: nameOf(THEIRS[0]!) }).first();
  expect(await cardOf(page, kael)).toBe("met:stats");
});

test("a team's face whose saved gear she already wears shows her as she stands", async ({
  page,
}) => {
  // The demo's saved gear IS what each member wears: one state, one column.
  await boot(page);
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByText("Demon Lord UNM").first().click();
  const lilitu = page.getByRole("img", { name: nameOf(DEMO_TEAM_IDS[0]!) }).first();
  expect(await cardOf(page, lilitu)).toBe("copy:full");
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
});

test("a saved arena battle's enemy without numbers shows her arena average", async ({ page }) => {
  await boot(page, {
    store_get: { ...demoStore(), teams: demoTeams(), ui: { lastChampionId: DEMO_TEAM_IDS[0] } },
    fight_archive_list: [
      {
        key: "arena1",
        startedMs: NOW - 30 * 60_000,
        turns: 12,
        // Classic Arena's stage in the corpus: the id names the arena.
        stageId: 3019001,
        engineVersion: 11700,
        allies: OURS.map(nameOf),
        allyTypeIds: OURS.map(typeOf),
        enemies: THEIRS.map(nameOf),
        enemyTypeIds: THEIRS.map(typeOf),
        hasBoss: false,
        skillsCast: [],
        effectsSeen: [],
        victory: false,
      },
    ],
  });
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  const dialog = await openSubject(page, "Past battle");
  const kael = dialog.getByRole("img", { name: nameOf(THEIRS[0]!) }).first();
  expect(await cardOf(page, kael)).toBe("met:stats");
});

test("a routine tile shows the gear its step fights in", async ({ page }) => {
  const step = (id: string, gear: boolean) => ({
    id,
    k: "arena",
    kind: "classic",
    teamIds: [301],
    gear,
  });
  await boot(page, {
    store_get: { ...demoStore(), teams: teamsSavedApart() },
    arena_saved_teams: [{ id: 301, name: "Classic five", position: 1, heroIds: DEMO_TEAM_IDS }],
    place_gate: { open: true, level: null },
    background_state: { active: false },
    store_load_family: byArg("family", {
      arenaLog: LOG,
      routines: {
        list: [{ id: "r1", name: "Daily", steps: [step("keeps", false), step("equips", true)] }],
        currentId: "r1",
      },
      legLog: null,
    }),
  });
  await openPage(page, "Routine");
  const faces = page.getByRole("img", { name: nameOf(DEMO_TEAM_IDS[0]!) });
  await expect(faces).toHaveCount(2);
  // Equip off: she fights in what she wears.
  expect(await cardOf(page, faces.first())).toBe("copy:full");
  await expect(page.getByText("Saved gear of Demon Lord UNM")).toHaveCount(0);
  // Equip on: the team's saved gear beside the gear now.
  await page.mouse.move(2, 2);
  expect(await cardOf(page, faces.last())).toBe("copy:full");
  await expect(page.getByText("Saved gear of Demon Lord UNM")).toBeVisible();
});

test("a day's line shows the gear its own team put on", async ({ page }) => {
  // A stage's own team (a Cursed City placement) equips other gear than the
  // step names: the line keeps that team, its faces hover its saved gear.
  const hero = DEMO_TEAM_IDS[0]!;
  await boot(page, {
    store_get: { ...demoStore(), teams: teamsSavedApart() },
    place_gate: { open: true, level: null },
    background_state: { active: false },
    store_load_family: byArg("family", {
      arenaLog: LOG,
      routines: {
        list: [
          {
            id: "r1",
            name: "Daily",
            steps: [{ id: "s1", k: "arena", kind: "classic", teamIds: [], gear: false }],
          },
        ],
        currentId: "r1",
      },
      legLog: {
        legs: {
          s1: [
            { atMs: NOW - 60_000, text: "Before", heroIds: [hero] },
            { atMs: NOW - 30_000, text: "Placed", heroIds: [hero], gearTeamId: "demo-cb" },
          ],
        },
      },
    }),
  });
  await openPage(page, "Routine");
  const faces = page.getByTestId("leg-log").getByRole("img", { name: nameOf(hero) });
  await expect(faces).toHaveCount(2);
  const placed = page
    .getByTestId("leg-log")
    .getByText("Placed")
    .locator("xpath=ancestor::*[.//img][1]")
    .getByRole("img", { name: nameOf(hero) });
  expect(await cardOf(page, placed)).toBe("copy:full");
  await expect(page.getByText("Saved gear of Demon Lord UNM")).toBeVisible();
  await page.mouse.move(2, 2);
  const before = page
    .getByTestId("leg-log")
    .getByText("Before")
    .locator("xpath=ancestor::*[.//img][1]")
    .getByRole("img", { name: nameOf(hero) });
  expect(await cardOf(page, before)).toBe("copy:full");
  await expect(page.getByText("Saved gear of Demon Lord UNM")).toHaveCount(0);
});

test("a group's face names the others and a build row reads that build", async ({ page }) => {
  // Six lost battles: Kael wore one build in the first three, another after.
  // Six won ones against others make the six losses stand out.
  const others = DEMO_CHAMPIONS.filter((c) => ![...OURS, ...THEIRS].includes(c.id))
    .slice(0, 4)
    .map((c) => c.id);
  const lost = (i: number) => {
    const b = battle(i);
    const fight = b.fights[0]!;
    return {
      ...b,
      won: false,
      points: -8,
      fights: [
        {
          ...fight,
          builds: fight.builds.map((u, k) =>
            !u.ally && k === OURS.length ? { ...u, sets: i <= 3 ? { "18": 4 } : { "15": 4 } } : u,
          ),
        },
      ],
    };
  };
  const won = (i: number) => {
    const b = battle(i);
    const fight = b.fights[0]!;
    return {
      ...b,
      enemyTeams: [others.map(typeOf)],
      fights: [
        {
          ...fight,
          builds: [
            ...fight.builds.filter((u) => u.ally),
            ...others.map((id, k) => build(id, false, 200 + k)),
          ],
        },
      ],
    };
  };
  const log = {
    ...LOG,
    battles: [...[1, 2, 3, 4, 5, 6].map(lost), ...[7, 8, 9, 10, 11, 12].map(won)],
  };
  await boot(page, { store_load_family: byArg("family", { arenaLog: log, routines: null }) });
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Summary", exact: true }).click();
  await page.getByRole("tab", { name: "Two", exact: true }).click();
  const strong = page
    .locator(".MuiPaper-root")
    .filter({ hasText: "Strongest champions" })
    .last()
    // The faces carry base ids, which the mock's hero list does not name.
    .locator("[data-face]");
  expect(await cardOf(page, strong.first())).toBe("met:stats");
  await expect(page.getByText(/^With .+, in 6 battles$/)).toBeVisible();

  await page.mouse.move(2, 2);
  await page.getByRole("tab", { name: "Matchups", exact: true }).click();
  await page.getByRole("button", { name: "By build" }).click();
  const rows = page
    .locator(".MuiPaper-root")
    .filter({ hasText: "hardest builds" })
    .last()
    .getByRole("img", { name: nameOf(THEIRS[0]!) });
  await expect(rows).toHaveCount(2);
  expect(await cardOf(page, rows.first())).toBe("met:stats");
  await expect(page.getByText("As met in 3 battles")).toBeVisible();
  // The card names the days it reads (hours apart: one day, or two across midnight).
  await expect(page.getByText(/^Battles (on .+|from .+ to .+)$/)).toBeVisible();
});
