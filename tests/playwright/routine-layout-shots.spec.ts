/**
 * THE ROUTINE PAGE, EVERY STATE, AT TWO WINDOW SIZES — pictures for a layout
 * review, not assertions. Run with `ROUTINE_SHOTS=1 npx playwright test
 * routine-layout-shots`; PNGs land in `ROUTINE_SHOTS_DIR` (default
 * `test-results/routine-shots`). Skipped in an ordinary e2e run: a pixel that
 * moves must never fail a build.
 *
 * The run is driven through the mocked backend and FROZEN in each state by a
 * call that never answers in time (`slow`): the board read (list), the
 * enemy's picker (opening), the saved teams (loading), the battle (playing).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { addStep } from "./menus";
import { expect, test, type Page } from "./fixtures";
import { byArg, mockTauri, slow, storeWithChampions } from "./tauri-mock";
import { openPage } from "./nav";

test.skip(process.env.ROUTINE_SHOTS !== "1", "layout pictures: ROUTINE_SHOTS=1");
test.describe.configure({ mode: "parallel" });

const OUT = process.env.ROUTINE_SHOTS_DIR ?? "test-results/routine-shots";
const SIZES = [
  { name: "default", width: 1100, height: 750 },
  { name: "full", width: 1920, height: 1080 },
] as const;
mkdirSync(OUT, { recursive: true });
const FREEZE = 600_000;
const NOW = Date.now();

const EXTRA = Array.from({ length: 12 }, (_, i) => ({
  id: 62 + i,
  typeId: 3000 + i * 10,
  name: `Champ ${i + 1}`,
}));
const HEROES = [60, 61, ...EXTRA.map((c) => c.id)];
const team = (id: number, name: string, k: number) => ({
  id,
  name,
  position: id,
  heroIds: HEROES.slice(k * 4, k * 4 + 4),
});

type Words = { team: string[]; enemy: string };
const SHORT: Words = { team: ["Speed", "Control", "Tanky"], enemy: "ixi7" };
const LONG: Words = {
  team: ["Bambam (Best) Nuker Squad", "Control with Mithrala", "Tanky Sustain Grind"],
  enemy: "TheVeryLongEnemyPlayerName_2026",
};

const enemy = (row: number, name: string, teams: number[][], power = 180_000) => ({
  row,
  userId: 900 + row,
  name,
  teamPower: power,
  accountPower: 3_000_000,
  status: "none",
  playable: true,
  teams,
});

function board(kind: "classic" | "tagTeam", words: Words, opts: { allSkip?: boolean } = {}) {
  const four = (s: number) => [7500 + s, 3560 + s, 9000 + s, 4100 + s];
  const teams = (s: number) =>
    kind === "tagTeam" ? [four(s), four(s + 1), four(s + 2)] : [four(s)];
  const names = [words.enemy, "Rival Two", "Somebody", "Kraken King", "Low Power", "Last One"];
  return {
    kind,
    enemies: names.map((n, i) => ({
      ...enemy(i, n, teams(i), opts.allSkip ? 9_000_000 : 120_000 + i * 20_000),
      status: opts.allSkip ? "won" : "none",
    })),
    freeRefresh: false,
    freeRefreshIn: "12m 30s",
    freeRefreshSecs: 750,
    refreshGems: 40,
    tokens: 10,
  };
}

async function boot(page: Page, overrides: Record<string, unknown>, words: Words) {
  const tag = [
    team(201, words.team[0]!, 0),
    team(202, words.team[1]!, 1),
    team(203, words.team[2]!, 2),
  ];
  await mockTauri(page, {
    overrides: {
      store_get: storeWithChampions(EXTRA),
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: tag,
      place_gate: { open: true, level: null },
      background_state: { active: false },
      ...overrides,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
}

async function addArenaLeg(page: Page, kind: "classic" | "tagTeam", words: Words) {
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, kind === "classic" ? "Classic Arena" : "Tag Team Arena");
  const dialog = page.getByRole("dialog");
  for (const n of words.team) await dialog.getByRole("checkbox", { name: n }).check();
  await dialog.getByRole("button", { name: "Save step" }).click();
  await expect(dialog).toHaveCount(0);
}

async function shots(page: Page, name: string) {
  for (const s of SIZES) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${name}--${s.name}.png` });
    // What scrolls and what is cut, as evidence beside the picture.
    const facts = await page.evaluate(() => {
      const label = (el: Element) => {
        const card = el.closest(".MuiPaper-root");
        const title = card?.querySelector(
          "h2, h3, [class*='caps'], .MuiTypography-caps",
        )?.textContent;
        return (title ?? el.textContent ?? "").trim().slice(0, 60);
      };
      const scrolls: { where: string; y: number; x: number }[] = [];
      const cut: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>("body *")) {
        const cs = getComputedStyle(el);
        const y = /auto|scroll/.test(cs.overflowY) ? el.scrollHeight - el.clientHeight : 0;
        const x = /auto|scroll/.test(cs.overflowX) ? el.scrollWidth - el.clientWidth : 0;
        if (y > 2 || x > 2) scrolls.push({ where: label(el), y, x });
        if (
          cs.textOverflow === "ellipsis" &&
          el.scrollWidth > el.clientWidth + 1 &&
          el.offsetParent !== null
        )
          cut.push((el.textContent ?? "").trim().slice(0, 80));
      }
      return { scrolls, cut };
    });
    writeFileSync(`${OUT}/${name}--${s.name}.json`, JSON.stringify(facts, null, 1));
    // The page scrolled to its end: what the first picture could not show.
    const page_ = facts.scrolls.find((x) => x.y > 2 && x.where);
    if (page_) {
      const moved = await page.evaluate(() => {
        let best: HTMLElement | null = null;
        for (const el of document.querySelectorAll<HTMLElement>("body *")) {
          const cs = getComputedStyle(el);
          if (!/auto|scroll/.test(cs.overflowY) || el.scrollHeight - el.clientHeight < 3) continue;
          if (!best || el.clientHeight > best.clientHeight) best = el;
        }
        if (!best) return false;
        best.scrollTop = best.scrollHeight;
        return true;
      });
      if (moved) {
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/${name}--${s.name}-end.png` });
        await page.evaluate(() => {
          for (const el of document.querySelectorAll<HTMLElement>("body *")) el.scrollTop = 0;
        });
      }
    }
  }
}

const freezeAt = {
  list: { arena_board: slow(null, FREEZE) },
  opening: { arena_open_enemy: slow(null, FREEZE) },
  loading: { arena_open_enemy: null, arena_select_teams: slow([], FREEZE) },
  playing: { arena_open_enemy: null },
} as const;
const squad = (kind: "classic" | "tagTeam") => ({
  arena_select_teams: HEROES.slice(0, kind === "classic" ? 4 : 12),
  arena_select_heroes: HEROES.slice(0, kind === "classic" ? 4 : 12),
});

test("00 no routine", async ({ page }) => {
  await boot(page, {}, SHORT);
  await expect(page.getByRole("button", { name: "No routine yet" })).toBeVisible();
  await shots(page, "00-no-routine");
});

test("01 idle with an arena step", async ({ page }) => {
  await boot(page, {}, SHORT);
  await addArenaLeg(page, "classic", SHORT);
  await shots(page, "01-idle-classic");
});

for (const [k, words] of [
  ["short", SHORT],
  ["long", LONG],
] as const)
  for (const kind of ["classic", "tagTeam"] as const)
    for (const phase of ["list", "opening", "loading", "playing"] as const)
      test(`10 ${kind} ${phase} ${k}`, async ({ page }) => {
        await boot(
          page,
          { arena_board: board(kind, words), ...squad(kind), ...freezeAt[phase] },
          words,
        );
        await addArenaLeg(page, kind, words);
        await page.getByRole("button", { name: "Play", exact: true }).click();
        await expect(page.getByTestId("run-now")).toBeVisible();
        if (phase === "playing") await expect(page.getByText("Battle time")).toBeVisible();
        if (phase !== "list")
          await expect(page.getByText(words.enemy, { exact: true }).first()).toBeVisible();
        await page.waitForTimeout(phase === "playing" ? 3_000 : 1_000);
        await shots(page, `10-${kind}-${phase}-${k}`);
      });

test("20 waiting for a free list", async ({ page }) => {
  await boot(page, { arena_board: board("classic", SHORT, { allSkip: true }) }, SHORT);
  await addArenaLeg(page, "classic", SHORT);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(2_000);
  await shots(page, "20-waiting");
});

void NOW;

const battle = (i: number, won: boolean, words: Words) => ({
  id: `b${i}`,
  kind: "classic",
  atMs: NOW - i * 60_000,
  enemyId: 100 + i,
  enemyName: i === 1 ? words.enemy : `Enemy ${i}`,
  enemyTeams: [[7500, 3560, 9000, 4100]],
  enemyPower: 300_000,
  enemyAccountPower: 5_000_000,
  teams: [{ id: 201, name: words.team[0] }],
  myPower: 870_000,
  won,
  points: won ? 8 : -8,
  rounds: [],
  chance: 0.6,
  tryN: 1,
  how: "auto",
});

for (const [k, words] of [
  ["short", SHORT],
  ["long", LONG],
] as const)
  test(`30 step picked, its day ${k}`, async ({ page }) => {
    const arenaLog = {
      battles: [1, 2, 3, 4, 5, 6].map((i) => battle(i, i % 3 !== 0, words)),
      avoided: [],
      gems: [],
    };
    await boot(page, { store_load_family: byArg("family", { arenaLog, routines: null }) }, words);
    await addArenaLeg(page, "classic", words);
    await page.getByText("Classic Arena", { exact: true }).first().click();
    await page.waitForTimeout(800);
    await shots(page, `30-step-day-${k}`);
  });

test("40 run ended", async ({ page }) => {
  await boot(page, { arena_board: { ...board("classic", SHORT), tokens: 0 } }, SHORT);
  await addArenaLeg(page, "classic", SHORT);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Ended", { exact: true })).toBeVisible();
  await shots(page, "40-ended");
});

/** A battle with every column its table can show: five a side, their
 *  builds and the box score. */
const FIVE = [7500, 3560, 9000, 4100, 3561];
const fullFight = {
  key: "k1",
  turns: 70,
  quick: false,
  units: [true, false].flatMap((ally) =>
    FIVE.map((typeId) => ({
      typeId,
      ally,
      dealt: 1_214_000,
      taken: 812_000,
      healed: 312_000,
      tried: 14,
      landed: 13,
      resisted: 11,
      turns: 12,
      kills: 3,
      died: true,
      buffs: 21,
      skills: [],
    })),
  ),
  builds: [true, false].flatMap((ally) =>
    FIVE.map((typeId) => ({
      typeId,
      ally,
      heroId: 0,
      stats: { speed: 312, accuracy: 288, resistance: 412 },
      sets: {},
      setSkills: [],
      pieces: [],
      masteries: [],
      level: 60,
      grade: 6,
      empower: 4,
      blessing: 0,
      blessingGrade: 0,
      relic: 0,
      relicRank: 0,
      relicLevel: 0,
      aura: null,
    })),
  ),
};

test("50 the log, every step", async ({ page }) => {
  const at = (min: number) => NOW - min * 60_000;
  const arenaLog = {
    battles: [
      { ...battle(1, true, LONG), fights: [fullFight] },
      ...[4, 9].map((i) => battle(i, i !== 4, LONG)),
    ],
    avoided: [],
    gems: [],
  };
  const legLog = {
    legs: {
      s1: [
        { atMs: at(20), text: "Reading the Clan Boss", heroIds: [] },
        { atMs: at(18), text: "Ultra Nightmare", heroIds: HEROES.slice(0, 5), won: true },
        { atMs: at(12), text: "Nightmare", heroIds: HEROES.slice(0, 5), won: false },
        { atMs: at(11), text: "No key left. The step is done.", heroIds: [] },
      ],
      s2: [
        { atMs: at(8), text: "Reading the enemy list", heroIds: [] },
        { atMs: at(5), text: "Waiting for the free new list (12m 30s)", heroIds: [] },
      ],
    },
  };
  const routines = {
    list: [
      {
        id: "r1",
        name: "Daily",
        steps: [
          { id: "s1", k: "clanBoss" },
          { id: "s2", k: "arena", kind: "classic", teamIds: [201, 202, 203] },
        ],
      },
    ],
    currentId: "r1",
  };
  await boot(page, { store_load_family: byArg("family", { arenaLog, routines, legLog }) }, LONG);
  await expect(page.getByText("Today, every step")).toBeVisible();
  await shots(page, "50-log-all");
  // A battle opened in the log: one side's table stands whole in the card.
  await page.getByText(LONG.enemy, { exact: true }).first().click();
  await expect(page.getByText("Their team", { exact: true })).toBeVisible();
  await shots(page, "52-log-battle-open");
  await page.getByText("Demon Lord", { exact: true }).first().click();
  await shots(page, "51-log-one-step");
});
