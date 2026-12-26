/**
 * THE OPTIMIZER PAGE, EVERY QUEUE STATE, AT TWO WINDOW SIZES — pictures for a
 * layout review, not assertions. Run with `OPTIMIZER_SHOTS=1 npx playwright
 * test optimizer-layout-shots`; PNGs land in `OPTIMIZER_SHOTS_DIR` (default
 * `test-results/optimizer-shots`). Skipped in an ordinary e2e run: a pixel that
 * moves must never fail a build.
 *
 * The account is the made-up demo one (`demo-account.ts`). A running team is
 * FROZEN by a search that never answers in time (`slow`). Beside each PNG a
 * `.json` says what scrolls and which text is cut.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "./fixtures";
import { byArg, DEFAULT_RESPONSES, mockTauri, slow } from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_CHAMPIONS,
  DEMO_ACCOUNT_VIEW,
  DEMO_GEAR,
  demoHeroSearch,
  demoHeroStats,
  demoKits,
  DEMO_TEAM_IDS,
  demoStore,
} from "./demo-account";

test.skip(process.env.OPTIMIZER_SHOTS !== "1", "layout pictures: OPTIMIZER_SHOTS=1");
test.describe.configure({ mode: "parallel" });

const OUT = process.env.OPTIMIZER_SHOTS_DIR ?? "test-results/optimizer-shots";
const SIZES = [
  { name: "default", width: 1100, height: 750 },
  { name: "full", width: 1920, height: 1080 },
] as const;
mkdirSync(OUT, { recursive: true });
const FREEZE = 600_000;

/** Made-up, 30+ characters: what a long name does to a row. */
const LONG_TEAM = "Clan Boss Unkillable Sustain Squad Mk II";
const LONG_CONFIG = "Sustain Nuker SPD ACC Clan Boss Variant Three";
const LONG_CHAMP = "Sir Reginald Featherstonehaugh the Third";

const IDS = DEMO_TEAM_IDS as number[];
const [A] = IDS as [number];
const SOLO = DEMO_CHAMPIONS[7]!.id;
/** A second team of three, on champions the first does not field. */
const IDS2 = [DEMO_CHAMPIONS[8]!.id, DEMO_CHAMPIONS[9]!.id, DEMO_CHAMPIONS[10]!.id];
/** A third team of three, for the groups pictures. */
const IDS3 = [DEMO_CHAMPIONS[11]!.id, DEMO_CHAMPIONS[12]!.id, DEMO_CHAMPIONS[13]!.id];

/** The third team's members when it shares a champion with the second. */
const SHARING = [IDS3[0]!, IDS3[1]!, IDS2[0]!];

const RUN_RESULT = {
  accountId: DEMO_ACCOUNT_ID,
  championId: A,
  elapsedMs: 1200,
  outcome: {
    builds: [
      { score: 2, totals: [2000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [9001], sets: [], damage: null },
    ],
    evaluated: 1,
    checked: 1,
    complete: true,
    reduction: [],
  },
  pool: { owned: 2, total: 2 },
  currentDamage: null,
  currentScore: 0.5,
};

/** Field order that is NOT the plan's: the top row must follow this one. */
const FIELD_ORDER = [IDS[3]!, IDS[0]!, IDS[4]!, IDS[1]!, IDS[2]!];

const teamOf = (name: string, order: number[] = IDS) => ({
  name,
  color: "#4dd0c0",
  unnamed: false,
  group: null,
  order,
  entries: Object.fromEntries(IDS.map((id) => [String(id), { savedAt: 1, gear: {} }])),
  plan: { members: IDS.map((heroId) => ({ heroId })) },
});

const outcome = (id: number, n: number) => ({
  score: 1,
  base: 0.5,
  builds: 1,
  finishedMs: 1,
  pieces: [9000 + id * 10 + n],
});

type Opts = {
  lastTeam?: string;
  queue?: Record<string, unknown>;
  teamName?: string;
  longChampion?: boolean;
  freeze?: boolean;
  /** `Team.order`; the plan keeps the run order. */
  fieldOrder?: number[];
  longConfig?: boolean;
  /** A second team (`p2`, three champions) beside the first. */
  secondTeam?: boolean;
  /** A third team (`p3`) as well: implies `secondTeam`. */
  thirdTeam?: boolean;
  /** The third team fields a champion of the second too (the flat group's "+1"). */
  sharedChamp?: boolean;
  /** The second team's members, when they are not `IDS2`. */
  p2Members?: number[];
  /** No stat weighted anywhere: the subject has nothing to score, so no draft. */
  noScore?: boolean;
};

async function boot(page: Page, opts: Opts) {
  const o = opts.thirdTeam ? { ...opts, secondTeam: true } : opts;
  const store = demoStore() as Record<string, unknown>;
  const typeOfA = DEMO_CHAMPIONS.find((c) => c.id === A)!.hero.id;
  const champs = (store.champions as { champions: { id: number; name: string }[] }).champions;
  // Only what the team wears: a whole vault keeps the page too busy to press.
  const fielded = o.thirdTeam ? [...IDS, ...IDS2, ...IDS3] : o.secondTeam ? [...IDS, ...IDS2] : IDS;
  store.artifacts = { artifacts: DEMO_GEAR.filter((p) => fielded.includes(p.heroId)) };
  if (o.longChampion) champs.find((c) => c.id === A)!.name = LONG_CHAMP;
  store.teams = {
    order: o.thirdTeam ? ["p1", "p2", "p3"] : o.secondTeam ? ["p1", "p2"] : ["p1"],
    teams: {
      p1: teamOf(o.teamName ?? "Demon Lord UNM", o.fieldOrder),
      ...(o.secondTeam
        ? {
            p2: {
              ...teamOf("Arena Tag Team", o.p2Members ?? IDS2),
              color: "#c9a24b",
              entries: Object.fromEntries(
                (o.p2Members ?? IDS2).map((id) => [String(id), { savedAt: 1, gear: {} }]),
              ),
              plan: { members: (o.p2Members ?? IDS2).map((heroId) => ({ heroId })) },
            },
          }
        : {}),
      ...(o.thirdTeam
        ? {
            p3: {
              ...teamOf("Hydra Poison Team", o.sharedChamp ? SHARING : IDS3),
              color: "#9b6bd6",
              entries: Object.fromEntries(
                (o.sharedChamp ? SHARING : IDS3).map((id) => [
                  String(id),
                  { savedAt: 1, gear: {} },
                ]),
              ),
              plan: { members: (o.sharedChamp ? SHARING : IDS3).map((heroId) => ({ heroId })) },
            },
          }
        : {}),
    },
    groups: [],
  };
  store.settings = Object.fromEntries(
    [...IDS, ...IDS2, ...IDS3, SOLO].map((id) => [
      String(id),
      { ehpPriority: o.noScore ? 0 : 100 },
    ]),
  );
  store.ui = { lastChampionId: A, ...(o.lastTeam ? { lastTeamId: o.lastTeam } : {}) };
  if (o.longConfig)
    store.presets = [
      { id: "c1", name: LONG_CONFIG, championId: A, preset: { settings: {} }, updatedMs: 1 },
    ];
  if (o.queue) store.optimizerQueue = o.queue;
  const board = DEFAULT_RESPONSES.account_board as Record<string, unknown>;
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: store,
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: Date.now() - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: { ...board, account: DEMO_ACCOUNT_VIEW },
      hero_search: demoHeroSearch().map((h) =>
        o.longChampion && h.id === typeOfA ? { ...h, name: LONG_CHAMP, shortName: LONG_CHAMP } : h,
      ),
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
      optimizer_run_account: o.freeze ? slow(RUN_RESULT, FREEZE) : RUN_RESULT,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // The first run after a source change builds the bundle while 20 pages
  // boot at once: wait on the state with room for that, never on a sleep. The
  // rail is the thing every picture is about, so it is waited for too.
  await expect(page.getByRole("tab", { name: /^Results/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Run queue", { exact: true })).toBeVisible({ timeout: 30_000 });
}

async function shots(page: Page, name: string) {
  for (const s of SIZES) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/${name}--${s.name}.png` });
    // What scrolls and what is cut, as evidence beside the picture.
    const facts = await page.evaluate(() => {
      const label = (el: Element) => {
        const title = el
          .closest(".MuiPaper-root")
          ?.querySelector("h2, h3, .MuiTypography-caps")?.textContent;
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
  }
}

const teamEntry = (id: string, state: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: "team",
  state,
  teamId: "p1",
  reserves: true,
  members: Object.fromEntries(IDS.map((h) => [String(h), state])),
  skippedMembers: [],
  skipped: false,
  ...extra,
});
const single = (id: string, heroId: number, state: string) => ({
  id,
  kind: "single",
  state,
  heroId,
  presetId: null,
  settings: null,
  reserves: false,
  reserveTop: 0,
  skipped: false,
});
const kept = {
  entries: [
    teamEntry("t", "done", {
      outcomes: Object.fromEntries(IDS.map((h, n) => [String(h), outcome(h, n)])),
    }),
    single("s", SOLO, "waiting"),
  ],
  reserved: Object.fromEntries(IDS.map((h, n) => [`t:${h}`, [9000 + h * 10 + n]])),
  held: {},
};

test("00 single champion", async ({ page }) => {
  await boot(page, {});
  await shots(page, "00-single");
});

test("01 team of five", async ({ page }) => {
  await boot(page, { lastTeam: "p1" });
  await page.getByRole("tab", { name: "Team" }).click();
  await shots(page, "01-team");
});

test("02 team, field order differs from run order", async ({ page }) => {
  await boot(page, { lastTeam: "p1", fieldOrder: FIELD_ORDER });
  await page.getByRole("tab", { name: "Team" }).click();
  await shots(page, "02-team-field-order");
});

test("10 queue empty", async ({ page }) => {
  await boot(page, { lastTeam: "p1" });
  await shots(page, "10-queue-empty");
});

test("11 queue one team waiting", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    queue: { entries: [teamEntry("t", "waiting")], reserved: {}, held: {} },
  });
  await shots(page, "11-queue-waiting");
});

test("12 queue team running", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    freeze: true,
    queue: {
      entries: [teamEntry("t", "waiting"), single("s", SOLO, "waiting")],
      reserved: {},
      held: {},
    },
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(1_500);
  await shots(page, "12-queue-running");
});

test("13 queue team finished", async ({ page }) => {
  await boot(page, { lastTeam: "p1", queue: kept });
  await shots(page, "13-queue-finished");
});

test("14 queue long names", async ({ page }) => {
  await boot(page, { lastTeam: "p1", teamName: LONG_TEAM, longChampion: true, queue: kept });
  await shots(page, "14-queue-long-names");
});

test("15 long names, single champion", async ({ page }) => {
  await boot(page, { teamName: LONG_TEAM, longChampion: true });
  await shots(page, "15-single-long-name");
});

test("16 long names, team running", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    teamName: LONG_TEAM,
    longChampion: true,
    freeze: true,
    queue: { entries: [teamEntry("t", "waiting")], reserved: {}, held: {} },
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(1_500);
  await shots(page, "16-queue-running-long-names");
});

test("17 long config name", async ({ page }) => {
  await boot(page, { lastTeam: "p1", longConfig: true });
  await page.setViewportSize({ width: 1100, height: 750 });
  await page.getByRole("button", { name: /No config/ }).click();
  await page
    .getByRole("menuitem", { name: new RegExp(LONG_CONFIG) })
    .first()
    .click();
  await shots(page, "17-long-config-name");
  // The cut name unrolls on the button's one plate, over its own words.
  await page.setViewportSize({ width: 1100, height: 750 });
  await page.getByRole("button", { name: /Sustain Nuker/ }).hover();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/17-long-config-name-hover--default.png` });
});

test("18 config note right after a load", async ({ page }) => {
  await boot(page, { lastTeam: "p1", longConfig: true });
  await page.setViewportSize({ width: 1100, height: 750 });
  await page.getByRole("button", { name: /No config/ }).click();
  await page
    .getByRole("menuitem", { name: new RegExp(LONG_CONFIG) })
    .first()
    .click();
  await shots(page, "18-config-note");
});

/** Two teams and a single, all finished and holding: the states of the rerun
 *  presses. The first team's third champion is the pointer's. */
const twoTeams = {
  entries: [
    teamEntry("t", "done", {
      outcomes: Object.fromEntries(IDS.map((h, n) => [String(h), outcome(h, n)])),
    }),
    {
      ...teamEntry("u", "done", {
        outcomes: Object.fromEntries(IDS2.map((h, n) => [String(h), outcome(h, n)])),
      }),
      teamId: "p2",
      members: Object.fromEntries(IDS2.map((h) => [String(h), "done"])),
    },
    { ...single("s", SOLO, "done"), outcome: outcome(SOLO, 0) },
  ],
  reserved: {
    ...Object.fromEntries(IDS.map((h, n) => [`t:${h}`, [9000 + h * 10 + n]])),
    ...Object.fromEntries(IDS2.map((h, n) => [`u:${h}`, [9000 + h * 10 + n]])),
  },
  held: {},
};

/** Every team in the rail unfolded (the label flips as each one opens). */
async function openMembers(page: Page) {
  const closed = page.getByRole("button", { name: "Show members" });
  while ((await closed.count()) > 0) await closed.first().click();
}

/** The queue's rows with their members open, then one press hovered at both
 *  sizes — the rows it touches wear a mark, and the press's plate is up. */
async function rerunHover(
  page: Page,
  name: string,
  press: "Run only this one" | "Run again from here",
) {
  await page.setViewportSize({ width: 1100, height: 750 });
  await openMembers(page);
  for (const s of SIZES) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(600);
    // The third champion of the first team: her row's own press. In DOM
    // order "only this one" sits on member rows alone (header 1 has none);
    // "from here" also sits on the first header, so hers is one further.
    const target = page
      .getByRole("button", { name: press })
      .nth(press === "Run only this one" ? 2 : 3);
    await target.scrollIntoViewIfNeeded();
    await target.hover();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${OUT}/${name}--${s.name}.png` });
    const plate = page.locator(".MuiTooltip-popper").last();
    const boxes = [
      await page.getByRole("button", { name: press }).first().boundingBox(),
      await plate.boundingBox(),
    ];
    const rail = (await page.getByRole("button", { name: "Hide members" }).first().boundingBox())!;
    const x0 = Math.max(0, Math.min(rail.x - 20, ...boxes.map((b) => b?.x ?? 1e9)) - 10);
    const clip = { x: x0, y: 0, width: s.width - x0, height: s.height };
    await page.screenshot({ path: `${OUT}/${name}-rail--${s.name}.png`, clip });
    await page.mouse.move(5, 5);
  }
}

test("20 rerun: only this one, pointer on a middle member", async ({ page }) => {
  await boot(page, { lastTeam: "p1", secondTeam: true, longChampion: true, queue: twoTeams });
  await rerunHover(page, "20-rerun-only-this-one", "Run only this one");
});

test("21 rerun: from here, pointer on a middle member", async ({ page }) => {
  await boot(page, { lastTeam: "p1", secondTeam: true, longChampion: true, queue: twoTeams });
  await rerunHover(page, "21-rerun-from-here", "Run again from here");
});

test("22 rerun: rest, nothing aimed", async ({ page }) => {
  await boot(page, { lastTeam: "p1", secondTeam: true, longChampion: true, queue: twoTeams });
  await page.setViewportSize({ width: 1100, height: 750 });
  await openMembers(page);
  await shots(page, "22-rerun-rest");
});

/** The draft: the screen's subject as the queue's last row, dimmed and dashed. */
test("30 draft alone (team selected, empty queue)", async ({ page }) => {
  await boot(page, { lastTeam: "p1", secondTeam: true });
  await shots(page, "30-draft-alone");
});

test("31 draft after one kept entry", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    secondTeam: true,
    queue: { entries: [single("s", SOLO, "waiting")], reserved: {}, held: {} },
  });
  await shots(page, "31-draft-after-kept");
});

test("32 draft after a finished team", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    secondTeam: true,
    queue: {
      entries: [
        {
          ...teamEntry("u", "done", {
            outcomes: Object.fromEntries(IDS2.map((h, n) => [String(h), outcome(h, n)])),
          }),
          teamId: "p2",
          members: Object.fromEntries(IDS2.map((h) => [String(h), "done"])),
        },
      ],
      reserved: Object.fromEntries(IDS2.map((h, n) => [`u:${h}`, [9000 + h * 10 + n]])),
      held: {},
    },
  });
  await shots(page, "32-draft-after-finished");
});

test("33 the subject is a kept entry (lit, Kept in queue)", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    secondTeam: true,
    queue: {
      entries: [
        teamEntry("t", "waiting"),
        { ...teamEntry("u", "waiting"), teamId: "p2", members: {} },
      ],
      reserved: {},
      held: {},
    },
  });
  await shots(page, "33-subject-kept");
});

test("34 draft with long names", async ({ page }) => {
  await boot(page, { lastTeam: "p1", teamName: LONG_TEAM, longChampion: true, secondTeam: true });
  await shots(page, "34-draft-long-names");
});

test("35 single champion draft", async ({ page }) => {
  await boot(page, {});
  await shots(page, "35-draft-single");
});

test("36 draft while a kept team runs", async ({ page }) => {
  await boot(page, {
    freeze: true,
    secondTeam: true,
    lastTeam: "p2",
    queue: { entries: [teamEntry("t", "waiting")], reserved: {}, held: {} },
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(1_500);
  await shots(page, "36-draft-while-running");
});

/** A subject that cannot run (nothing to score): no draft, an idle LEAN card. */
test("37 idle, nothing to run", async ({ page }) => {
  await boot(page, { noScore: true });
  await shots(page, "37-idle-empty");
});

// ---------------------------------------------------------------------------
// GROUPS: Solo and gear groups. Entries are stored in the live shape.
// ---------------------------------------------------------------------------

/** The rail whole: a tall window shows what the 750px one scrolls, clipped to
 *  the right-hand column so the pictures can be read at full size. */
async function tall(page: Page, name: string) {
  await page.setViewportSize({ width: 1100, height: 1500 });
  await page.waitForTimeout(600);
  await page.screenshot({
    path: `${OUT}/${name}-rail--tall.png`,
    clip: { x: 740, y: 0, width: 360, height: 1500 },
  });
}

const gteam = (
  id: string,
  teamId: string,
  members: number[],
  group: string,
  state = "waiting",
) => ({
  id,
  kind: "team",
  state,
  teamId,
  group,
  members: state === "waiting" ? {} : Object.fromEntries(members.map((h) => [String(h), state])),
  skippedMembers: [],
  skipped: false,
  outcomes:
    state === "done" ? Object.fromEntries(members.map((h, n) => [String(h), outcome(h, n)])) : {},
});
const gsingle = (id: string, heroId: number, group: string, state = "waiting") => ({
  id,
  kind: "single",
  state,
  heroId,
  presetId: null,
  teamCopy: null,
  group,
  reserveTop: group === "solo" ? 0 : 1,
  outcome: state === "done" ? outcome(heroId, 0) : null,
  skipped: false,
});

test("40 groups: single champion, Into = Solo", async ({ page }) => {
  await boot(page, {});
  await shots(page, "40-groups-single");
  await tall(page, "40-groups-single");
});

test("41 groups: one team, Into = Gear group, Solo empty", async ({ page }) => {
  await boot(page, { lastTeam: "p1" });
  await shots(page, "41-groups-one-team");
  await tall(page, "41-groups-one-team");
});

test("42 groups: three teams in one gear group, a Solo champion", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    thirdTeam: true,
    queue: {
      groups: ["gear"],
      entries: [
        gsingle("s", SOLO, "solo"),
        gteam("a", "p1", IDS, "gear", "done"),
        gteam("b", "p2", IDS2, "gear"),
        gteam("c", "p3", IDS3, "gear"),
      ],
      reserved: Object.fromEntries(IDS.map((h, n) => [`a:${h}`, [9000 + h * 10 + n]])),
      held: {},
    },
  });
  await shots(page, "42-groups-three-teams");
  await tall(page, "42-groups-three-teams");
});

test("43 groups: two gear groups, the Into list open", async ({ page }) => {
  await boot(page, {
    lastTeam: "p3",
    thirdTeam: true,
    queue: {
      groups: ["g1", "g2"],
      entries: [
        gsingle("s", SOLO, "solo"),
        gteam("a", "p1", IDS, "g1"),
        gteam("b", "p2", IDS2, "g2"),
      ],
      reserved: {},
      held: {},
    },
  });
  await page.setViewportSize({ width: 1100, height: 750 });
  await page.getByRole("button", { name: /^Into / }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/43-groups-into-menu--default.png` });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/43-groups-into-menu--full.png` });
  await page.keyboard.press("Escape");
  await shots(page, "43-groups-two-gear-groups");
  await tall(page, "43-groups-two-gear-groups");
});

test("44 groups: long names", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    teamName: LONG_TEAM,
    longChampion: true,
    secondTeam: true,
    queue: {
      groups: ["g1", "g2"],
      entries: [gsingle("s", A, "solo"), gteam("a", "p1", IDS, "g1"), gteam("b", "p2", IDS2, "g2")],
      reserved: {},
      held: {},
    },
  });
  await shots(page, "44-groups-long-names");
  await tall(page, "44-groups-long-names");
});

test("45 groups: a group's menu open", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    secondTeam: true,
    queue: {
      groups: ["g1", "g2"],
      entries: [gteam("a", "p1", IDS, "g1"), gteam("b", "p2", IDS2, "g2")],
      reserved: {},
      held: {},
    },
  });
  await page.setViewportSize({ width: 1100, height: 750 });
  await page
    .locator('[data-queue-group="gear"]')
    .nth(1)
    .getByRole("button", { name: "More" })
    .click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/45-groups-menu--default.png` });
});

// ---------------------------------------------------------------------------
// FLATTEN: a gear group's one numbered order across its teams.
// ---------------------------------------------------------------------------

/** One gear group of three teams (the third shares a champion with the
 *  second), flat or not. */
const flatQueue = (flat: boolean, state = "waiting") => ({
  groups: ["gear"],
  flat: flat ? ["gear"] : [],
  flatOrder: {},
  entries: [
    gteam("a", "p1", IDS, "gear", state),
    gteam("b", "p2", IDS2, "gear", state),
    gteam("c", "p3", SHARING, "gear", state),
  ],
  reserved: {},
  held: {},
});

const flatBoot = { lastTeam: "p1", thirdTeam: true, sharedChamp: true } as const;

/** The rail's group header and the boxes that must not move between the two views. */
async function headerBoxes(page: Page) {
  return page.evaluate(() => {
    const g = document.querySelectorAll('[data-queue-group="gear"]')[0]!;
    const r = (el: Element | null) => {
      const b = el?.getBoundingClientRect();
      return b ? [b.x, b.y, b.width, b.height].map(Math.round) : null;
    };
    return {
      glyph: r(g.querySelector('[data-group-slot="flatten"]')),
      more: r(g.querySelector('button[aria-label="More"]')),
      group: r(g),
    };
  });
}

test("50 flatten: a gear group of three teams, flat", async ({ page }) => {
  await boot(page, { ...flatBoot, queue: flatQueue(true) });
  await shots(page, "50-flat");
  await tall(page, "50-flat");
});

test("51 flatten: the same group back to team by team", async ({ page }) => {
  await boot(page, { ...flatBoot, queue: flatQueue(true) });
  await page.setViewportSize({ width: 1100, height: 750 });
  const flat = await headerBoxes(page);
  await page.getByRole("button", { name: "Back to team by team" }).click();
  await page.waitForTimeout(400);
  const back = await headerBoxes(page);
  writeFileSync(`${OUT}/51-flat-header-boxes.json`, JSON.stringify({ flat, back }, null, 1));
  expect(back.glyph).toEqual(flat.glyph);
  expect(back.more).toEqual(flat.more);
  await shots(page, "51-flat-back");
  await tall(page, "51-flat-back");
});

test("52 flatten: hover on the glyph, and on a +1 badge", async ({ page }) => {
  await boot(page, { ...flatBoot, queue: flatQueue(false) });
  await page.setViewportSize({ width: 1100, height: 750 });
  await page.getByRole("button", { name: "Flatten" }).hover();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/52-flat-glyph-hover--default.png` });
  await page.getByRole("button", { name: "Flatten" }).click();
  await page.getByRole("button", { name: "Back to team by team" }).hover();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/52-flat-glyph-hover-on--default.png` });
  await page.getByText("+1", { exact: true }).hover();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/52-flat-copies-hover--default.png` });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.getByText("+1", { exact: true }).hover();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/52-flat-copies-hover--full.png` });
});

test("53 flatten: a flat group while it runs", async ({ page }) => {
  await boot(page, { ...flatBoot, freeze: true, queue: flatQueue(true) });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(1_500);
  await shots(page, "53-flat-running");
  await tall(page, "53-flat-running");
  await page.setViewportSize({ width: 1100, height: 750 });
  await page.getByRole("button", { name: "Back to team by team" }).hover();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/53-flat-running-glyph-hover--default.png` });
});

test("54 flatten: finished flat group, long names", async ({ page }) => {
  await boot(page, {
    ...flatBoot,
    teamName: LONG_TEAM,
    longChampion: true,
    queue: flatQueue(true, "done"),
  });
  await shots(page, "54-flat-finished-long-names");
  await tall(page, "54-flat-finished-long-names");
});

// A team whose every member is built above by an earlier entry of its group.
const INSIDE = IDS.slice(0, 2);
const insideQueue = (a: string, b: string) => ({
  groups: ["gear"],
  entries: [gteam("a", "p1", IDS, "gear", a), gteam("b", "p2", INSIDE, "gear", b)],
  reserved:
    a === "done" ? Object.fromEntries(IDS.map((h, n) => [`a:${h}`, [9000 + h * 10 + n]])) : {},
  held: {},
});

for (const [n, a, b] of [
  ["rest", "waiting", "waiting"],
  ["a-done", "done", "waiting"],
  ["b-settled", "done", "done"],
] as const) {
  test(`45 built above: team inside another, ${n}`, async ({ page }) => {
    await boot(page, {
      lastTeam: "p1",
      secondTeam: true,
      p2Members: INSIDE,
      queue: insideQueue(a, b),
    });
    await shots(page, `45-inside-${n}`);
    await tall(page, `45-inside-${n}`);
  });
}

test("45 built above: team inside another, A running", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    secondTeam: true,
    p2Members: INSIDE,
    freeze: true,
    queue: insideQueue("waiting", "waiting"),
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(1_500);
  await shots(page, "45-inside-running");
  await tall(page, "45-inside-running");
});

// ---------------------------------------------------------------------------
// POLISH: hidden Solo and its drop zone, the draft at full look, the only
// group's menu, the idle and settled readout.
// ---------------------------------------------------------------------------

test("60 solo empty is hidden", async ({ page }) => {
  await boot(page, {
    lastTeam: "p2",
    secondTeam: true,
    queue: { groups: ["g1"], entries: [gteam("a", "p1", IDS, "g1")], reserved: {}, held: {} },
  });
  await shots(page, "60-solo-hidden");
  await tall(page, "60-solo-hidden");
});

test("61 solo drop zone during a drag", async ({ page }) => {
  await boot(page, {
    lastTeam: "p2",
    secondTeam: true,
    queue: { groups: ["g1"], entries: [gteam("a", "p1", IDS, "g1")], reserved: {}, held: {} },
  });
  for (const s of SIZES) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(600);
    const grip = page.locator('[data-queue-group="gear"]').getByLabel("Reorder").first();
    const box = (await grip.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 14, { steps: 4 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 28, { steps: 4 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/61-solo-drop-zone--${s.name}.png` });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(300);
  }
});

test("62 into menu: solo, new group, two gear groups", async ({ page }) => {
  await boot(page, {
    lastTeam: "p3",
    thirdTeam: true,
    queue: {
      groups: ["g1", "g2"],
      entries: [
        gsingle("s", SOLO, "solo"),
        gteam("a", "p1", IDS, "g1"),
        gteam("b", "p2", IDS2, "g2"),
      ],
      reserved: {},
      held: {},
    },
  });
  for (const s of SIZES) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: /^Into / }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/62-into-menu--${s.name}.png` });
    await page.keyboard.press("Escape");
  }
});

test("63 draft team at full look under a kept one", async ({ page }) => {
  await boot(page, {
    lastTeam: "p2",
    secondTeam: true,
    queue: { groups: ["g1"], entries: [gteam("a", "p1", IDS, "g1")], reserved: {}, held: {} },
  });
  await shots(page, "63-draft-full-look");
  await tall(page, "63-draft-full-look");
});

test("64 the only gear group's menu: Clear group", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    queue: { groups: ["g1"], entries: [gteam("a", "p1", IDS, "g1")], reserved: {}, held: {} },
  });
  for (const s of SIZES) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(400);
    await page
      .locator('[data-queue-group="gear"]')
      .first()
      .getByRole("button", { name: "More" })
      .click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/64-only-group-menu--${s.name}.png` });
    await page.keyboard.press("Escape");
  }
});

test("65 settled queue: 2 of 2 done", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    queue: {
      groups: ["g1"],
      entries: [gteam("a", "p1", IDS, "g1", "done"), gteam("b", "p2", IDS2, "g1", "done")],
      reserved: {},
      held: {},
    },
    secondTeam: true,
  });
  await shots(page, "65-settled");
  await tall(page, "65-settled");
});

test("66 running, for the readout's position", async ({ page }) => {
  await boot(page, {
    lastTeam: "p1",
    freeze: true,
    queue: { groups: ["g1"], entries: [gteam("a", "p1", IDS, "g1")], reserved: {}, held: {} },
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(1_500);
  await shots(page, "66-running");
  await tall(page, "66-running");
});

test("67 both drop zones during a drag (tall)", async ({ page }) => {
  await boot(page, {
    lastTeam: "p2",
    secondTeam: true,
    queue: { groups: ["g1"], entries: [gteam("a", "p1", IDS, "g1")], reserved: {}, held: {} },
  });
  await page.setViewportSize({ width: 1100, height: 1500 });
  await page.waitForTimeout(600);
  const grip = page.locator('[data-queue-group="gear"]').getByLabel("Reorder").first();
  const box = (await grip.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 14, { steps: 4 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 28, { steps: 4 });
  await page.waitForTimeout(500);
  await page.screenshot({
    path: `${OUT}/67-both-zones-rail--tall.png`,
    clip: { x: 740, y: 0, width: 360, height: 1500 },
  });
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("68 draft's rerun hover (says what happens once kept)", async ({ page }) => {
  await boot(page, {
    lastTeam: "p2",
    secondTeam: true,
    queue: {
      groups: ["g1"],
      entries: [gteam("a", "p1", IDS, "g1", "done")],
      reserved: Object.fromEntries(IDS.map((h, n) => [`a:${h}`, [9000 + h * 10 + n]])),
      held: {},
    },
  });
  for (const s of SIZES) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(400);
    await page
      .locator("[data-queue-draft]")
      .getByRole("button", { name: "Run again from here" })
      .first()
      .hover();
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/68-draft-rerun-hover--${s.name}.png` });
    await page.mouse.move(0, 0);
  }
});
